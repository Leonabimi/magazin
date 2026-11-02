// empties.test.ts — returnable crates and kegs (empties.ts): deliveries add to
// a shop's balance, the driver's count of returned empties takes away,
// corrections, who may see and change what.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string) => (await api('POST', '/auth/login', undefined, { email, password: 'demo1234', portal })).body.token as string

describe('empties', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string
  let crate: Json, other: Json, biz: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    const products = (await api('GET', '/products', owner)).body.products.filter((p: Json) => p.available > 20)
    ;[crate, other] = products
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
  })
  afterAll(async () => { await app?.close(); reseed() })

  const deliver = async (lines: { productId: string; qty: number }[], emptiesReturned?: Record<string, number>) => {
    const o = (await api('POST', '/orders', client, { lines })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    await api('POST', `/orders/${o.id}/pick`, wh)
    const r = await api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Jordi', emptiesReturned })
    expect(r.status).toBe(200)
    return o
  }
  const balance = async (tok = owner) => (await api('GET', `/empties?businessId=${biz.id}`, tok)).body

  test('a product is marked returnable, with the value of its crate', async () => {
    const r = await api('PATCH', `/products/${crate.id}`, owner, { returnable: true, deposit: 3.5 })
    expect(r.body.product).toMatchObject({ returnable: true, deposit: 3.5 })
    expect((await api('GET', '/products', client)).body.products.find((p: Json) => p.id === crate.id).returnable).toBe(true)
    expect((await balance()).balances).toEqual([])
  })

  test('delivering returnable products adds to the shop\'s empties; others don\'t', async () => {
    await deliver([{ productId: crate.id, qty: 4 }, { productId: other.id, qty: 2 }])
    const b = await balance()
    expect(b.balances).toEqual([expect.objectContaining({ business_id: biz.id, product_id: crate.id, qty: 4, deposit: 3.5, value: 14 })])
    expect(b.total).toEqual({ qty: 4, value: 14 })
  })

  test('order lines say which products are crates or kegs, for the driver, who has no catalog', async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: crate.id, qty: 1 }, { productId: other.id, qty: 1 }] })).body.order
    expect((await api('GET', '/products', driver)).status).toBe(403)
    const seen = (await api('GET', '/orders', driver)).body.orders.find((x: Json) => x.id === o.id)
    const by = Object.fromEntries(seen.lines.map((l: Json) => [l.product_id, l.returnable]))
    expect(by[crate.id]).toBe(1)
    expect(by[other.id]).toBe(0)
    await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
  })

  test('empties the shop gives back at the door are taken off; unknown or non-returnable products are ignored', async () => {
    await deliver([{ productId: crate.id, qty: 2 }], { [crate.id]: 5, [other.id]: 3, nope: 1 })
    expect((await balance()).balances[0].qty).toBe(1)               // 4 + 2 − 5
  })

  test('a count corrects the balance; staff without inv.receive cannot', async () => {
    expect((await api('POST', '/empties/adjust', driver, { businessId: biz.id, productId: crate.id, count: 9 })).status).toBe(403)
    expect((await api('POST', '/empties/adjust', wh, { businessId: biz.id, productId: other.id, count: 9 })).status).toBe(400)
    expect((await api('POST', '/empties/adjust', wh, { businessId: biz.id, productId: crate.id, count: -1 })).status).toBe(400)
    const r = await api('POST', '/empties/adjust', wh, { businessId: biz.id, productId: crate.id, count: 6, note: 'counted in the bar' })
    expect(r.status).toBe(200)
    expect(r.body.balances[0].qty).toBe(6)
    expect((await api('POST', '/empties/adjust', manager, { businessId: biz.id, productId: crate.id, qty: -6 })).body.balances).toEqual([])
    const feed = (await api('GET', '/activity', owner)).body
    expect(JSON.stringify(feed)).toContain('Empties corrected for Bar Cremat')
  })

  test('history lists every movement with its order and who did it', async () => {
    const m = (await api('GET', `/empties/history?businessId=${biz.id}&productId=${crate.id}`, owner)).body.movements
    expect(m.map((x: Json) => [x.kind, x.qty])).toEqual([['adjusted', -6], ['adjusted', 5], ['returned', -5], ['delivered', 2], ['delivered', 4]])
    expect(m.find((x: Json) => x.kind === 'returned').order_code).toMatch(/\S/)
    expect(m[1]).toMatchObject({ note: 'counted in the bar', by_name: expect.any(String) })
  })

  test('a shop sees only its own empties, whatever it asks for', async () => {
    await deliver([{ productId: crate.id, qty: 3 }])
    const others = (await api('GET', '/businesses', owner)).body.businesses.filter((b: Json) => b.id !== biz.id)
    const mine = (await api('GET', `/empties?businessId=${others[0].id}`, client)).body.balances
    expect(mine.length).toBe(1)
    expect(mine.every((b: Json) => b.business_id === biz.id)).toBe(true)
    expect((await api('POST', '/empties/adjust', client, { businessId: biz.id, productId: crate.id, count: 0 })).status).toBe(403)
  })
})
