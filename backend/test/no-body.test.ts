// no-body.test.ts — every write endpoint sent nothing: no body at all (no
// content type, as a bare `curl -X POST` sends), an id that names nothing, and
// for the order, product, shop, invoice and member endpoints a real id too.
// Each answers a 4xx with an error code, or does what an empty request means;
// none answers 500. Then the shapes a client can send that are not an object, and
// last the two sign-outs, which end the sessions the other tests use.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function send(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, payload?: string, type = 'application/json') {
  const headers: Record<string, string> = {}
  if (payload !== undefined) headers['content-type'] = type
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload })
  let body: Json
  try { body = res.body ? JSON.parse(res.body) : {} } catch { body = { raw: res.body } }
  return { status: res.statusCode, body }
}
const login = async (email: string, portal: string) =>
  (await send('POST', '/auth/login', undefined, JSON.stringify({ email, password: 'demo1234', portal }))).body.token as string

/** Every POST / PATCH / PUT / DELETE the routes declare, read from their source. */
function writeRoutes(): [string, string][] {
  const dir = fileURLToPath(new URL('../src/routes/', import.meta.url))
  const out = new Set<string>()
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    for (const m of readFileSync(dir + f, 'utf8').matchAll(/app\.(post|patch|put|delete)(?:<[^>]*>)?\('([^']+)'/g)) out.add(`${m[1].toUpperCase()} ${m[2]}`)
  }
  return [...out].filter((r) => !r.includes('/_db/')).sort().map((r) => r.split(' ') as [string, string])
}

describe('write endpoints sent nothing', () => {
  let owner: string, client: string
  const ids: Record<string, string> = {}
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client] = await Promise.all([login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client')])
    const get = async (url: string) => (await send('GET', url, owner)).body
    const product = (await get('/products')).products.find((p: Json) => p.active && p.available > 5)
    const shop = (await get('/businesses')).businesses.find((b: Json) => b.name === 'Bar Cremat')
    const placed = await send('POST', '/orders', owner, JSON.stringify({ businessId: shop.id, lines: [{ productId: product.id, qty: 1 }] }))
    ids.order = placed.body.order.id; ids.product = product.id; ids.business = shop.id
    ids.invoice = (await get('/invoices'))[0]?.id ?? (await get('/invoices')).invoices?.[0]?.id
    ids.member = (await get('/team')).find?.((m: Json) => m.role_key === 'driver')?.id ?? (await get('/team')).members?.find((m: Json) => m.role_key === 'driver')?.id
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('the route list is read from the source; the real ids were found', () => {
    expect(Object.values(ids).every((v) => typeof v === 'string' && v.length > 0)).toBe(true)
    const routes = writeRoutes()
    expect(routes.length).toBeGreaterThan(55)
    expect(routes).toContainEqual(['POST', '/orders'])
  })

  test('no body and an id that names nothing: never a 500, always an error code when refused', async () => {
    const problems: string[] = []
    for (const [method, path] of writeRoutes()) {
      if (path.startsWith('/auth/delete-account') || path.startsWith('/auth/logout')) continue   // tried on their own below
      const url = path.replace(/:[a-zA-Z]+/g, 'nothing-here')
      for (const tok of [owner, client]) {
        const r = await send(method as InjectOptions['method'] & string, url, tok)
        if (r.status >= 500) problems.push(`${method} ${url} → ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`)
        else if (r.status >= 400 && !r.body?.error?.code) problems.push(`${method} ${url} → ${r.status} without an error code`)
      }
    }
    expect(problems).toEqual([])
  })

  test('no body on a real order, product, shop, invoice and member: a 4xx, or nothing changes', async () => {
    const real = (path: string) => path
      .replace(/^\/orders\/:id/, `/orders/${ids.order}`).replace(/^\/products\/:id/, `/products/${ids.product}`)
      .replace(/^\/businesses\/:id/, `/businesses/${ids.business}`).replace(/^\/invoices\/:id/, `/invoices/${ids.invoice}`)
      .replace(/^\/(members|team)\/:id/, `/$1/${ids.member}`)
    const problems: string[] = []
    for (const [method, path] of writeRoutes()) {
      if (method === 'DELETE' || path.startsWith('/auth/')) continue
      const url = real(path)
      if (url === path || url.includes(':')) continue
      const r = await send(method as InjectOptions['method'] & string, url, owner)
      if (r.status >= 500) problems.push(`${method} ${url} → ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`)
    }
    expect(problems).toEqual([])
    // An empty change to the order changes nothing in it.
    const o = (await send('GET', `/orders/${ids.order}`, owner)).body.order
    expect(o.lines).toHaveLength(1)
  })

  test('closing an account with nothing sent asks for the password', async () => {
    const r = await send('POST', '/auth/delete-account', client)
    expect(r.status).toBe(400)
    expect(r.body.error.code).toBeTruthy()
  })

  test('bodies that are not an object: a list, a number, a string, null, broken JSON, plain text', async () => {
    const problems: string[] = []
    const bodies: [string, string][] = [['[]', 'application/json'], ['42', 'application/json'], ['"x"', 'application/json'], ['null', 'application/json'], ['{"lines": [', 'application/json'], ['lines=1', 'text/plain']]
    for (const path of ['/orders', `/orders/${ids.order}`, '/products', '/businesses', '/promotions', '/shop-prices', '/standing-orders', '/van/sales', '/purchases', '/team', '/auth/login', '/auth/signup', '/errors']) {
      const method = path.startsWith('/orders/') ? 'PATCH' : 'POST'
      for (const [payload, type] of bodies) {
        const r = await send(method, path, owner, payload, type)
        if (r.status >= 500) problems.push(`${method} ${path} ${payload} (${type}) → ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`)
      }
    }
    expect(problems).toEqual([])
  })

  test('signing out with nothing sent ends the session; with no login at all it is still a plain yes', async () => {
    expect(await send('POST', '/auth/logout')).toEqual({ status: 200, body: { ok: true } })
    expect((await send('POST', '/auth/logout-everywhere')).status).toBe(401)
    expect(await send('POST', '/auth/logout', client)).toEqual({ status: 200, body: { ok: true } })
    expect((await send('GET', '/me', client)).status).toBe(401)
    expect(await send('POST', '/auth/logout-everywhere', owner)).toEqual({ status: 200, body: { ok: true } })
    expect((await send('GET', '/me', owner)).status).toBe(401)
  })
})
