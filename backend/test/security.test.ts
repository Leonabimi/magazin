// security.test.ts — attacks tried as real logins, kept as tests so they stay
// refused: a shop acting on another shop's orders, lists, statement, standing
// orders or replayed idempotency key; client-sent prices; bad quantities; text
// typed at the door; forged tokens (alg none, the default secret); staff above
// their role; the sign-in lockout, including a forged X-Forwarded-For behind one
// proxy, and a flood of made-up emails from one address; signing out (one
// session, or everywhere); a shop login without a shop; SQL-ish ids and
// __proto__ bodies; security headers.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import jwt from 'jsonwebtoken'
import { buildApp, trustProxyFor } from '../src/app.ts'
import { db } from '../src/db.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: Json }> {
  const h: Record<string, string> = { ...headers }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (tok) h.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers: h, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string) => (await api('POST', '/auth/login', undefined, { email, password: 'demo1234', portal })).body.token as string

describe('attacks stay refused', () => {
  let owner: string, manager: string, wh: string, driver: string, shopA: string, shopB: string
  let shops: Json[], product: Json, orderB: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, manager, wh, driver] = await Promise.all([login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    shops = db.prepare('SELECT id, email, name FROM businesses WHERE email IS NOT NULL ORDER BY code LIMIT 2').all() as Json[]
    ;[shopA, shopB] = await Promise.all([login(shops[0].email, 'client'), login(shops[1].email, 'client')])
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 50)
    orderB = (await api('POST', '/orders', shopB, { lines: [{ productId: product.id, qty: 1 }] })).body.order
  })
  afterAll(async () => { await app?.close(); reseed() })

  test("a shop can't order as, read, change or cancel another shop", async () => {
    const as = await api('POST', '/orders', shopA, { businessId: shops[1].id, lines: [{ productId: product.id, qty: 1 }] })
    expect(as.body.order.business_id).toBe(shops[0].id)
    expect((await api('GET', `/orders/${orderB.id}`, shopA)).status).toBe(404)
    expect([403, 404]).toContain((await api('PATCH', `/orders/${orderB.id}`, shopA, { notes: 'x' })).status)
    expect([403, 404]).toContain((await api('POST', `/orders/${orderB.id}/cancel`, shopA, {})).status)
    expect((await api('GET', `/businesses/${shops[1].id}`, shopA)).status).toBe(404)
    expect([403, 404]).toContain((await api('GET', `/businesses/${shops[1].id}/statement`, shopA)).status)
    const so = await api('POST', '/standing-orders', shopA, { businessId: shops[1].id, days: [1], lines: [{ productId: product.id, qty: 1 }] })
    if (so.status === 200) expect(so.body.standingOrder.business_id).toBe(shops[0].id)
  })

  test("asking a list for another shop's id still gives only your own", async () => {
    const other = shops[1].id
    for (const url of ['/orders', '/returns', '/standing-orders', '/empties', '/empties/history', '/shop-prices', '/invoices', '/credit-notes', '/fiscal/receipts']) {
      const r = await api('GET', `${url}?businessId=${other}`, shopA)
      if (r.status !== 200) continue
      const text = JSON.stringify(r.body)
      expect(text.includes(other) || text.includes(shops[1].name), url).toBe(false)
    }
  })

  test("another login's Idempotency-Key never replays its order", async () => {
    const key = `probe-${Date.now()}`
    const first = await api('POST', '/orders', shopA, { lines: [{ productId: product.id, qty: 1 }] }, { 'idempotency-key': key })
    const again = await api('POST', '/orders', shopA, { lines: [{ productId: product.id, qty: 1 }] }, { 'idempotency-key': key })
    expect(again.body.order.id).toBe(first.body.order.id)                     // same login: replayed
    const other = await api('POST', '/orders', shopB, { lines: [{ productId: product.id, qty: 1 }] }, { 'idempotency-key': key })
    expect(other.status).toBe(200)
    expect(other.body.order.id).not.toBe(first.body.order.id)                  // another shop: its own new order
    expect(other.body.order.business_id).toBe(shops[1].id)
    expect(JSON.stringify(other.body)).not.toContain(shops[0].name)
    expect((await api('POST', '/orders', shopA, { lines: [{ productId: product.id, qty: 1 }] }, { 'idempotency-key': 'k'.repeat(201) })).status).toBe(400)
  })

  test('prices come from the server; bad quantities are refused', async () => {
    const r = await api('POST', '/orders', shopA, { lines: [{ productId: product.id, qty: 1, price: 0.01, unitPrice: 0.01, unit_price: 0.01 }], total: 0.01 })
    expect(r.body.order.total).toBeCloseTo(product.sale_price, 2)
    for (const qty of [-5, 0, 1e9, 'NaN', null]) expect((await api('POST', '/orders', shopA, { lines: [{ productId: product.id, qty }] })).status, String(qty)).toBeGreaterThanOrEqual(400)
  })

  test('a token signed with the real key but with no member, or pointing at another workspace, is refused', async () => {
    const secret = process.env.JWT_SECRET!
    const claims = jwt.decode(owner) as Record<string, unknown>
    delete claims.iat; delete claims.exp                  // re-signed below with their own times
    expect((await api('GET', '/me', jwt.sign({ wid: claims.wid }, secret, { algorithm: 'HS256' }))).status).toBe(401)
    expect((await api('GET', '/me', jwt.sign({ ...claims, mid: 42 }, secret, { algorithm: 'HS256' }))).status).toBe(401)
    const elsewhere = jwt.sign({ ...claims, wid: 'another-workspace' }, secret, { algorithm: 'HS256', expiresIn: '1h' })
    const r = await api('GET', '/me', elsewhere)
    expect(r.status).toBe(401)
    expect(r.body.error.message).toBe('token/workspace mismatch')
  })

  test('text typed at the door is kept to a sensible length', async () => {
    const o = (await api('POST', '/orders', owner, { businessId: shops[0].id, lines: [{ productId: product.id, qty: 1 }] })).body.order
    for (const step of ['approve', 'invoice', 'pick']) expect((await api('POST', `/orders/${o.id}/${step}`, owner, {})).status, step).toBe(200)
    expect((await api('POST', `/orders/${o.id}/deliver`, owner, { signedByName: 'x'.repeat(10_000), notes: 'y'.repeat(10_000) })).status).toBe(200)
    const d = db.prepare('SELECT signed_by_name, notes FROM deliveries WHERE order_id = ?').get(o.id) as Json
    expect([d.signed_by_name.length, d.notes.length]).toEqual([120, 500])
  })

  test('forged tokens are refused: alg none, and one signed with the default development secret', async () => {
    expect((await api('GET', '/me', jwt.sign({ mid: 'x' }, '', { algorithm: 'none' as never }))).status).toBe(401)
    expect((await api('GET', '/me', jwt.sign(jwt.decode(owner) as object, 'magazin-dev-secret-change-me'))).status).toBe(401)
  })

  test('staff stay inside their role', async () => {
    expect((await api('PATCH', '/workspace', manager, { name: 'Hacked' })).status).toBe(403)
    expect((await api('POST', `/orders/${orderB.id}/approve`, driver, {})).status).toBe(403)
    expect((await api('POST', `/orders/${orderB.id}/approve`, wh, {})).status).toBe(403)
    expect((await api('POST', '/invoices/x/payments', shopA, { amount: 1 })).status).toBe(403)
    expect((await api('GET', '/team', shopA)).status).toBe(403)
    const team = (await api('GET', '/team', owner)).body.members as Json[]
    expect(team.flatMap((m) => Object.keys(m)).some((k) => /hash|password|token/i.test(k))).toBe(false)
  })

  test('SQL-ish ids and __proto__ bodies do nothing', async () => {
    expect((await api('GET', `/orders/${encodeURIComponent("' OR 1=1 --")}`, shopA)).status).toBe(404)
    await api('GET', `/products?q=${encodeURIComponent("'; DROP TABLE products; --")}`, owner)
    expect((db.prepare('SELECT COUNT(*) n FROM products').get() as Json).n).toBeGreaterThan(0)
    await app.inject({ method: 'PATCH', url: `/products/${product.id}`, headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' }, payload: '{"__proto__":{"admin":true},"name":"Proto"}' })
    expect(({} as Json).admin).toBeUndefined()
  })

  test('every reply carries the security headers', async () => {
    const h = (await app.inject({ method: 'GET', url: '/me' })).headers
    expect(h['x-content-type-options']).toBe('nosniff')
    expect(h['referrer-policy']).toBeTruthy()
  })
})

describe('the sign-in lockout behind a proxy (TRUST_PROXY)', () => {
  test('one hop is believed, never a client-sent address before it', () => {
    const trust = trustProxyFor('1') as (a: string, hop: number) => boolean
    expect([trust('172.18.0.3', 0), trust('203.0.113.9', 1)]).toEqual([true, false])
    expect(trustProxyFor('true')).toBeTypeOf('function')
    expect([trustProxyFor(undefined), trustProxyFor('0'), trustProxyFor('yes')]).toEqual([false, false, false])
  })

  test('a forged X-Forwarded-For per attempt does not get round the lockout; real clients stay apart', async () => {
    reseed()
    process.env.TRUST_PROXY = '1'
    const proxied = await buildApp({ logger: false })
    try {
      const attempt = (xff: string, password: string) => proxied.inject({ method: 'POST', url: '/auth/login', remoteAddress: '172.18.0.2', headers: { 'content-type': 'application/json', 'x-forwarded-for': xff }, payload: JSON.stringify({ email: 'owner@leon.es', password, portal: 'owner' }) })
      const codes: number[] = []
      for (let i = 0; i < 12; i++) codes.push((await attempt(`203.0.113.${i}, 198.51.100.7`, 'wrong' + i)).statusCode)
      expect(codes.slice(0, 8).every((c) => c === 401)).toBe(true)
      expect(codes.slice(8).every((c) => c === 429)).toBe(true)                   // locked, whatever the client claimed
      // Another real client (another address added by the proxy) is not locked out by it.
      expect((await attempt('198.51.100.8', 'demo1234')).statusCode).toBe(200)
    } finally {
      delete process.env.TRUST_PROXY
      await proxied.close()
    }
  })
})

describe('a flood of sign-ins with made-up emails', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })
  const attempt = (ip: string, email: string, password = 'wrong-password') => app.inject({
    method: 'POST', url: '/auth/login', remoteAddress: ip, headers: { 'content-type': 'application/json' },
    payload: JSON.stringify({ email, password, portal: 'owner' }),
  })

  test('one address is stopped after 30 failures whatever the emails, before any more passwords are checked', async () => {
    for (let i = 0; i < 30; i++) expect((await attempt('203.0.113.9', `nobody-${i}@flood.test`)).statusCode).toBe(401)
    const locked = await attempt('203.0.113.9', 'someone-new@flood.test')
    expect(locked.statusCode).toBe(429)
    expect(JSON.parse(locked.body).error.code).toBe('TOO_MANY_ATTEMPTS')
    // The right password from that address waits too; another address signs in as usual.
    expect((await attempt('203.0.113.9', 'owner@leon.es', 'demo1234')).statusCode).toBe(429)
    expect((await attempt('203.0.113.10', 'owner@leon.es', 'demo1234')).statusCode).toBe(200)
  })
})

describe('signing out', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test('"Sign out" ends that session on the server; the same login on another device stays signed in', async () => {
    const phone = await login('nuria@leon.es', 'staff')
    const laptop = await login('nuria@leon.es', 'staff')
    expect((await api('POST', '/auth/logout', phone)).status).toBe(200)
    expect((await api('GET', '/me', phone)).status).toBe(401)
    expect((await api('GET', '/me', laptop)).status).toBe(200)
    // No token, or a broken one: the same answer, and nothing else happens.
    expect((await api('POST', '/auth/logout')).status).toBe(200)
    expect((await api('POST', '/auth/logout', 'not-a-token')).status).toBe(200)
  })

  test('"Sign out everywhere" ends every session of that login, and no one else\'s', async () => {
    const phone = await login('pau@leon.es', 'staff')
    const laptop = await login('pau@leon.es', 'staff')
    const colleague = await login('nuria@leon.es', 'staff')
    expect((await api('POST', '/auth/logout-everywhere', phone)).status).toBe(200)
    expect((await api('GET', '/me', phone)).status).toBe(401)
    expect((await api('GET', '/me', laptop)).status).toBe(401)
    expect((await api('GET', '/me', colleague)).status).toBe(200)
    expect((await api('POST', '/auth/logout-everywhere')).status).toBe(401)
    expect((await api('GET', '/me', await login('pau@leon.es', 'staff'))).status).toBe(200)
  })

  test("a shop login that has lost its shop is refused, never shown every shop's orders", async () => {
    const shop = db.prepare("SELECT u.email, wm.id AS member, wm.business_id FROM workspace_members wm JOIN users u ON u.id = wm.user_id WHERE wm.member_type = 'client_user' AND wm.status = 'active' LIMIT 1").get() as Json
    const tok = await login(shop.email, 'client')
    expect((await api('GET', '/orders', tok)).status).toBe(200)
    db.prepare('UPDATE workspace_members SET business_id = NULL WHERE id = ?').run(shop.member)
    try {
      expect((await api('GET', '/orders', tok)).status).toBe(401)
      expect((await api('GET', '/invoices', tok)).status).toBe(401)
    } finally {
      db.prepare('UPDATE workspace_members SET business_id = ? WHERE id = ?').run(shop.business_id, shop.member)
    }
  })
})
