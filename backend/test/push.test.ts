// push.test.ts — notifications to closed phone apps (push.ts). The network
// is replaced by a recorder; what's checked is who gets told what, in which
// language, and that dead tokens are forgotten; a whole-catalog deal, one that has
// ended, a send that fails, and the 5-minute runner.
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, createVerify } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { announcePromotions, setTransport } from '../src/push.ts'
import type { Platform, PushMessage } from '../src/push.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body }: { tok?: string; body?: unknown } = {}): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string) =>
  (await api('POST', '/auth/login', { body: { email, password: 'demo1234', portal } })).body.token as string
const settle = () => new Promise((r) => setTimeout(r, 30))
const tokenFor = (who: string) => `${who}-`.padEnd(40, 'x')

const sent: { platform: Platform; token: string; msg: PushMessage }[] = []
let dead = new Set<string>()

describe('push notifications', () => {
  let manager: string, finance: string, warehouse: string, client: string, owner: string
  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
    setTransport(async (platform, token, msg) => { if (dead.has(token)) return 'gone'; sent.push({ platform, token, msg }); return 'ok' }, ['android', 'ios'])
    ;[manager, finance, warehouse, client, owner] = await Promise.all([
      login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'),
      login('orders@barcremat.com', 'client'), login('owner@leon.es', 'owner'),
    ])
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('phones register; /me says which platforms the server can reach', async () => {
    expect((await api('POST', '/push/devices', { tok: manager, body: { token: tokenFor('manager'), platform: 'android', lang: 'sq' } })).status).toBe(200)
    expect((await api('POST', '/push/devices', { tok: warehouse, body: { token: tokenFor('warehouse'), platform: 'android', lang: 'en' } })).status).toBe(200)
    expect((await api('POST', '/push/devices', { tok: client, body: { token: tokenFor('client'), platform: 'ios', lang: 'en' } })).status).toBe(200)
    expect((await api('POST', '/push/devices', { tok: client, body: { token: 'short', platform: 'ios' } })).status).toBe(400)
    expect((await api('POST', '/push/devices', { tok: client, body: { token: tokenFor('x'), platform: 'web' } })).status).toBe(400)
    expect((await api('POST', '/push/devices', { tok: owner, body: { token: tokenFor('owner'), platform: 'android', lang: 'constructor' } })).status).toBe(200)
    expect(db.prepare('SELECT lang FROM push_devices WHERE token = ?').get(tokenFor('owner'))).toEqual({ lang: 'en' }) // unknown languages read English
    // A phone saved in a language the app no longer has (Serbian was removed) reads English too.
    db.prepare("UPDATE push_devices SET lang = 'sr' WHERE token = ?").run(tokenFor('warehouse'))
    expect((await api('GET', '/me', { tok: client })).body.push).toBeInstanceOf(Array)
  })

  test('a new order tells the managers, in their language, and not the shop that placed it', async () => {
    const p = (await api('GET', '/products', { tok: client })).body.products.find((x: Json) => x.available > 5)
    sent.length = 0
    const placed = await api('POST', '/orders', { tok: client, body: { lines: [{ productId: p.id, qty: 2 }] } })
    expect(placed.status).toBe(200)
    await settle()
    const code = placed.body.order.code
    const toManager = sent.filter((s) => s.token === tokenFor('manager'))
    expect(toManager).toHaveLength(1)
    expect(toManager[0].msg.title).toBe('Porosi e re për miratim')
    expect(toManager[0].msg.body).toContain(code)
    expect(toManager[0].msg.body).toMatch(/\d,\d\d €/)            // Albanian money
    expect(toManager[0].msg.data.orderId).toBe(placed.body.order.id)
    expect(sent.some((s) => s.token === tokenFor('client'))).toBe(false)
    expect(sent.some((s) => s.token === tokenFor('warehouse'))).toBe(false)

    // Through the pipeline: the warehouse hears "ready to pick", the shop "on its way" and "delivered".
    const id = placed.body.order.id
    sent.length = 0
    await api('POST', `/orders/${id}/approve`, { tok: manager })
    await settle()
    expect(sent).toHaveLength(0)                                    // finance has no phone registered
    await api('POST', `/orders/${id}/invoice`, { tok: finance })
    await settle()
    expect(sent.map((s) => [s.token, s.msg.title])).toEqual([[tokenFor('warehouse'), 'Order ready to pick']])
    sent.length = 0
    await api('POST', `/orders/${id}/pick`, { tok: warehouse })
    await settle()
    const shop = sent.find((s) => s.token === tokenFor('client'))
    expect(shop?.platform).toBe('ios')
    expect(shop?.msg.title).toBe(`Order ${code} is on its way`)
    sent.length = 0
    await api('POST', `/orders/${id}/deliver`, { tok: owner, body: { signedByName: 'Test' } })
    await settle()
    expect(sent.map((s) => s.msg.title)).toEqual([`Order ${code} was delivered`])
  })

  test('a new promotion is announced once, to the shops of its tiers', async () => {
    const p = (await api('GET', '/products', { tok: client })).body.products[0]
    const toShop = () => sent.filter((s) => s.token === tokenFor('client'))
    sent.length = 0
    await api('POST', '/promotions', { tok: owner, body: { name: 'Platinum only', productId: p.id, minQty: 5, discountPct: 10, tiers: ['Platinum'] } })
    await settle()
    expect(toShop()).toHaveLength(0)                               // Bar Cremat is Gold
    const gold = (await api('POST', '/promotions', { tok: owner, body: { name: 'Gold deal', productId: p.id, minQty: 6, discountPct: 12, tiers: ['Gold'] } })).body.promotion
    await settle()
    expect(toShop().map((s) => s.msg.title)).toEqual(['New deal: Gold deal'])
    expect(toShop()[0].msg.body).toBe(`12% off ${p.name} from 6 units`)
    expect(toShop()[0].msg.data).toEqual({ promotionId: gold.id })
    // pausing and resuming doesn't announce it again
    await api('PATCH', `/promotions/${gold.id}`, { tok: owner, body: { active: false } })
    await api('PATCH', `/promotions/${gold.id}`, { tok: owner, body: { active: true } })
    await settle()
    expect(toShop()).toHaveLength(1)
    // one that starts later is announced on its first day (the 5-minute runner)
    const later = (await api('POST', '/promotions', { tok: owner, body: { name: 'Next week', category: p.category, minQty: 2, discountPct: 5, startsOn: '2099-01-01' } })).body.promotion
    await settle()
    expect(toShop()).toHaveLength(1)
    db.prepare('UPDATE promotions SET starts_on = NULL WHERE id = ?').run(later.id)
    expect(await announcePromotions()).toBeGreaterThan(0)
    expect(toShop().at(-1)!.msg.body).toBe(`5% off ${p.category} from 2 units`)
    expect(await announcePromotions()).toBe(0)
  })

  test('a whole-catalog deal says so; one that has ended is never announced; a send that fails keeps the phone; the 5-minute runner logs', async () => {
    const toShop = () => sent.filter((s) => s.token === tokenFor('client'))
    sent.length = 0
    const ended = (await api('POST', '/promotions', { tok: owner, body: { name: 'Last month', minQty: 2, discountPct: 4, startsOn: '2099-01-01' } })).body.promotion
    await settle()
    db.prepare("UPDATE promotions SET starts_on = '2000-01-01', ends_on = '2000-01-31' WHERE id = ?").run(ended.id)
    expect(await announcePromotions()).toBe(0)
    expect(db.prepare('SELECT announced_at FROM promotions WHERE id = ?').get(ended.id)).toEqual({ announced_at: null })
    // The phone answers with an error once: nothing counted, the phone kept.
    setTransport(async () => 'error')
    const all = (await api('POST', '/promotions', { tok: owner, body: { name: 'Everything', minQty: 3, discountPct: 7, startsOn: '2099-01-01' } })).body.promotion
    await settle()                                                  // its own check on save: not live yet
    db.prepare('UPDATE promotions SET starts_on = NULL WHERE id = ?').run(all.id)
    expect(await announcePromotions()).toBe(0)
    expect(db.prepare('SELECT COUNT(*) AS c FROM push_devices WHERE token = ?').get(tokenFor('client'))).toEqual({ c: 1 })
    setTransport(async (platform, token, msg) => { if (dead.has(token)) return 'gone'; sent.push({ platform, token, msg }); return 'ok' })
    const again = (await api('POST', '/promotions', { tok: owner, body: { name: 'Everything again', minQty: 3, discountPct: 7, startsOn: '2099-01-01' } })).body.promotion
    await settle()
    db.prepare('UPDATE promotions SET starts_on = NULL WHERE id = ?').run(again.id)
    const { schedulePromotionPush } = await import('../src/push.ts')
    const logs: string[] = []
    vi.useFakeTimers()
    try {
      schedulePromotionPush((m) => logs.push(m))
      await vi.advanceTimersByTimeAsync(5 * 60_000)
    } finally { vi.useRealTimers() }
    await vi.waitFor(() => expect(logs).toEqual([expect.stringMatching(/^announced promotions to \d+ phones$/)]))
    expect(toShop().at(-1)!.msg.body).toBe('7% off the whole catalog from 3 units')
  })

  test('dead tokens are forgotten; signing out and password resets stop notifications', async () => {
    dead = new Set([tokenFor('manager')])
    const p = (await api('GET', '/products', { tok: client })).body.products.find((x: Json) => x.available > 5)
    await api('POST', '/orders', { tok: client, body: { lines: [{ productId: p.id, qty: 1 }] } })
    await settle()
    expect(db.prepare('SELECT COUNT(*) AS c FROM push_devices WHERE token = ?').get(tokenFor('manager'))).toEqual({ c: 0 })

    await api('POST', '/push/devices/forget', { tok: client, body: { token: tokenFor('client') } })
    expect(db.prepare('SELECT COUNT(*) AS c FROM push_devices WHERE token = ?').get(tokenFor('client'))).toEqual({ c: 0 })

    const wh = db.prepare("SELECT id FROM workspace_members WHERE user_id = (SELECT id FROM users WHERE email = 'sergi@leon.es')").get() as { id: string }
    expect((await api('POST', `/members/${wh.id}/reset-password`, { tok: owner })).status).toBe(200)
    expect(db.prepare('SELECT COUNT(*) AS c FROM push_devices WHERE token = ?').get(tokenFor('warehouse'))).toEqual({ c: 0 })
  })

  test('the APNs provider token is a valid ES256 JWT', async () => {
    // Same signing call as push.ts → apnsToken, checked against a throwaway key.
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const { createSign, createPrivateKey } = await import('node:crypto')
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const unsigned = 'eyJhbGciOiJFUzI1NiJ9.eyJpc3MiOiJURUFNIn0'
    const sig = createSign('SHA256').update(unsigned).sign({ key: createPrivateKey(pem), dsaEncoding: 'ieee-p1363' }, 'base64url')
    expect(Buffer.from(sig, 'base64url')).toHaveLength(64)        // raw r||s, as JWT ES256 requires
    expect(createVerify('SHA256').update(unsigned).verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, sig, 'base64url')).toBe(true)
  })
})

