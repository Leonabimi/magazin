// edit.test.ts — changing an order before it is invoiced (PATCH /orders/:id):
// reservations move by the difference, totals follow, and who may edit when.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'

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
const reserved = (id: string) => (db.prepare('SELECT reserved FROM products WHERE id = ?').get(id) as { reserved: number }).reserved

describe('editing an order', () => {
  let client: string, manager: string, finance: string, driver: string
  let a: Json, b: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[client, manager, finance, driver] = await Promise.all([
      login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    const ps = (await api('GET', '/products', client)).body.products.filter((p: Json) => p.available > 20)
    ;[a, b] = ps
  })
  afterAll(async () => { await app?.close(); reseed() })

  const place = async (lines: Json[]) => (await api('POST', '/orders', client, { lines })).body.order

  test('changing quantities moves the reservation by the difference and recomputes the total', async () => {
    const ra = reserved(a.id), rb = reserved(b.id)
    const o = await place([{ productId: a.id, qty: 2 }])
    expect(reserved(a.id)).toBe(ra + 2)
    const r = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 5 }, { productId: b.id, qty: 1 }] })
    expect(r.status).toBe(200)
    expect(reserved(a.id)).toBe(ra + 5)
    expect(reserved(b.id)).toBe(rb + 1)
    expect(r.body.order.item_count).toBe(6)
    expect(r.body.order.total).toBeCloseTo(a.sale_price * 5 + b.sale_price * 1, 2)
    // removing a line releases it
    await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: b.id, qty: 1 }] })
    expect(reserved(a.id)).toBe(ra)
    // and cancelling afterwards releases exactly what is left
    await api('POST', `/orders/${o.id}/cancel`, manager, { reason: 'test' })
    expect(reserved(b.id)).toBe(rb)
  })

  test('lines already ordered keep their price', async () => {
    const o = await place([{ productId: a.id, qty: 1 }])
    db.prepare('UPDATE products SET sale_price = sale_price + 10 WHERE id = ?').run(a.id)
    const r = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 2 }] })
    expect(r.body.order.lines[0].price).toBe(a.sale_price)
    db.prepare('UPDATE products SET sale_price = sale_price - 10 WHERE id = ?').run(a.id)
  })

  test('more than is in stock is refused and nothing changes', async () => {
    const o = await place([{ productId: a.id, qty: 1 }])
    const before = reserved(a.id)
    const r = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 1_000_000 }] })
    expect(r.status).toBe(409)
    expect(reserved(a.id)).toBe(before)
  })

  test('a shop may edit its order only while it waits for approval', async () => {
    const o = await place([{ productId: a.id, qty: 1 }])
    expect((await api('PATCH', `/orders/${o.id}`, client, { lines: [{ productId: a.id, qty: 3 }], notes: 'Hyrja nga mbrapa' })).status).toBe(200)
    await api('POST', `/orders/${o.id}/approve`, manager)
    const late = await api('PATCH', `/orders/${o.id}`, client, { lines: [{ productId: a.id, qty: 4 }] })
    expect(late.status).toBe(422)
    // staff still can until it's invoiced
    expect((await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 4 }] })).status).toBe(200)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    expect((await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 5 }] })).body.error.code).toBe('WRONG_STAGE')
  })

  test('the edit is recorded; empty orders and roles without ord.create are refused', async () => {
    const o = await place([{ productId: a.id, qty: 1 }])
    await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 2 }] })
    const ev = (await api('GET', `/orders/${o.id}`, manager)).body.events.find((e: Json) => e.kind === 'edited')
    expect(JSON.parse(ev.payload).changes).toEqual([{ sku: a.sku, from: 1, to: 2 }])
    expect((await api('PATCH', `/orders/${o.id}`, manager, { lines: [] })).status).toBe(400)
    expect((await api('PATCH', `/orders/${o.id}`, driver, { notes: 'x' })).status).toBe(403)
  })

  test('an order out for delivery cannot be cancelled, and other reservations stay intact', async () => {
    const finance = await login('nuria@leon.es', 'staff'), wh = await login('sergi@leon.es', 'staff')
    const out = await place([{ productId: a.id, qty: 2 }])
    await api('POST', `/orders/${out.id}/approve`, manager)
    await api('POST', `/orders/${out.id}/invoice`, finance)
    await api('POST', `/orders/${out.id}/pick`, wh)
    const waiting = await place([{ productId: a.id, qty: 3 }])
    const held = reserved(a.id)
    const r = await api('POST', `/orders/${out.id}/cancel`, manager, { reason: 'x' })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('WRONG_STAGE')
    expect(reserved(a.id)).toBe(held)
    // a picking order can still be cancelled and gives back exactly its own units
    await api('POST', `/orders/${waiting.id}/approve`, manager)
    await api('POST', `/orders/${waiting.id}/invoice`, finance)
    expect((await api('POST', `/orders/${waiting.id}/cancel`, manager, { reason: 'x' })).status).toBe(200)
    expect(reserved(a.id)).toBe(held - 3)
  })

  test("a shop's change is held to the minimum and the delivery days on offer; staff may go under it and pick any day ahead", async () => {
    const owner = await login('owner@leon.es', 'owner')
    const was = (await api('GET', '/workspace', owner)).body.workspace.minOrder
    const o = await place([{ productId: a.id, qty: 3 }])
    expect((await api('PATCH', '/workspace', owner, { minOrder: 100000 })).status).toBe(200)
    try {
      const small = await api('PATCH', `/orders/${o.id}`, client, { lines: [{ productId: a.id, qty: 1 }] })
      expect(small.status).toBe(422)
      expect(small.body.error).toMatchObject({ code: 'BELOW_MINIMUM', details: { minimum: 100000 } })
      expect((await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 1 }] })).status).toBe(200)
    } finally {
      await api('PATCH', '/workspace', owner, { minOrder: was })
    }
    const far = await api('PATCH', `/orders/${o.id}`, client, { deliveryDate: '2099-01-05' })
    expect(far.status).toBe(422)
    expect(far.body.error.code).toBe('DELIVERY_DATE')
    expect(far.body.error.details.options.length).toBeGreaterThan(0)
    const moved = await api('PATCH', `/orders/${o.id}`, manager, { deliveryDate: '2099-01-05' })
    expect(moved.status).toBe(200)
    expect(moved.body.order.delivery_date).toBe('2099-01-05')
  })

  test("another shop's order is invisible", async () => {
    const o = await place([{ productId: a.id, qty: 1 }])
    const owner = await login('owner@leon.es', 'owner')
    const xamp = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'El Xampanyet')
    await api('POST', `/businesses/${xamp.id}/contacts`, owner, { name: 'Rosa', email: 'rosa.edit@xampanyet.cat', password: 'demo1234' })
    const other = await login('rosa.edit@xampanyet.cat', 'client')
    expect(other).toBeTruthy()
    expect((await api('PATCH', `/orders/${o.id}`, other, { notes: 'x' })).status).toBe(404)
  })
})
