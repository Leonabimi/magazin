// orders-edges.test.ts — the order endpoints with unusual input: staff naming no
// shop, a date that isn't a date, priority and notes, lines at zero or below, a
// product taken off sale while an order holds it, a driver given where there was
// none, and cancelling what can't be cancelled or without a reason. Notes of only
// spaces, an empty delivery date, older lines with no list price, a deal kept on an
// unchanged line, a driver set before picking, an exception that isn't one.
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

describe('orders with unusual input', () => {
  let owner: string, manager: string, finance: string, wh: string, client: string
  let a: Json, b: Json, shop: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, manager, finance, wh, client] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
    ;[a, b] = (await api('GET', '/products', owner)).body.products.filter((p: Json) => p.available > 20 && p.active)
    shop = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'Bar Cremat')
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('staff must name the shop; a date must be a date; priority, channel and notes are kept, anything else falls back', async () => {
    expect((await api('POST', '/orders', manager, { lines: [{ productId: a.id, qty: 1 }] })).body.error.message).toBe('businessId is required')
    expect((await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 1 }], deliveryDate: '12/11/2026' })).status).toBe(400)
    expect((await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 1 }], deliveryDate: '2026-02-31x' })).status).toBe(400)
    const high = (await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 1 }], priority: 'High', channel: 'Email', notes: '  Back door  ' })).body.order
    expect(high).toMatchObject({ priority: 'High', channel: 'Email', notes: 'Back door' })
    const odd = (await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 1 }], priority: 'Urgent!!', channel: 'Fax', notes: 42 })).body.order
    expect(odd).toMatchObject({ priority: 'Normal', channel: 'Manual', notes: '' })
    // Lines at zero or below, or with no product, are left out; nothing left is refused.
    expect((await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 0 }, { productId: a.id, qty: -3 }, { qty: 2 }] })).status).toBe(400)
    expect((await api('POST', '/orders', manager, { businessId: shop.id, lines: 'two crates' })).status).toBe(400)
    for (const o of [high, odd]) await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
  })

  test('changing an order: a bad date, a line set to 0 goes, a negative one is ignored, notes cleared', async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }], notes: 'ring twice' })).body.order
    expect((await api('PATCH', `/orders/${o.id}`, client, { deliveryDate: 'tomorrow' })).status).toBe(400)
    const r = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 3 }, { productId: b.id, qty: 0 }, { productId: b.id, qty: -1 }], notes: null })
    expect(r.status).toBe(200)
    expect(r.body.order.lines.map((l: Json) => [l.product_id, l.qty])).toEqual([[a.id, 3]])
    expect(r.body.order.notes).toBe('')
    await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
  })

  test('a product taken off sale while an order holds it: the order keeps it, but more of it, or a new one, is refused', async () => {
    const fresh = (await api('POST', '/products', owner, { name: 'Lëng sezonal', sku: 'SEZ-9', salePrice: 4, openingStock: 20 })).body.product
    const other = (await api('POST', '/products', owner, { name: 'Lëng tjetër', sku: 'SEZ-10', salePrice: 4, openingStock: 20 })).body.product
    const o = (await api('POST', '/orders', client, { lines: [{ productId: fresh.id, qty: 2 }] })).body.order
    db.prepare('UPDATE products SET active = 0 WHERE id IN (?, ?)').run(fresh.id, other.id)
    expect((await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: fresh.id, qty: 2 }] })).status).toBe(200)
    const more = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: fresh.id, qty: 2 }, { productId: other.id, qty: 1 }] })
    expect(more.status).toBe(409)
    expect(more.body.error.details.shortages).toEqual([expect.objectContaining({ product_id: other.id, reason: 'unavailable' })])
    await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
  })

  test('with no driver free at picking the order waits; the Owner then gives it one (no "moved from")', async () => {
    // Every driver off: nobody is given the order when it is picked.
    db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE role_key = 'driver'").run()
    try {
      const o = (await api('POST', '/orders', client, { lines: [{ productId: a.id, qty: 1 }] })).body.order
      for (const [tok, step] of [[manager, 'approve'], [finance, 'invoice'], [wh, 'pick']] as const) expect((await api('POST', `/orders/${o.id}/${step}`, tok)).status).toBe(200)
      expect(db.prepare('SELECT driver_user_id FROM orders WHERE id = ?').get(o.id)).toEqual({ driver_user_id: null })
      db.prepare("UPDATE workspace_members SET status = 'active' WHERE role_key = 'driver'").run()
      const andreu = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'andreu@leon.es')
      const r = await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: andreu.user_id })
      expect(r.status).toBe(200)
      const ev = db.prepare("SELECT payload FROM order_events WHERE order_id = ? AND kind = 'driver_assigned'").get(o.id) as { payload: string }
      expect(JSON.parse(ev.payload)).toEqual({ driver: 'Andreu Mas' })
    } finally {
      db.prepare("UPDATE workspace_members SET status = 'active' WHERE role_key = 'driver'").run()
    }
  })

  test('a delivered order can not be cancelled; one cancelled without a reason says "cancelled"', async () => {
    const delivered = db.prepare("SELECT id FROM orders WHERE stage = 'delivered' LIMIT 1").get() as { id: string }
    const r = await api('POST', `/orders/${delivered.id}/cancel`, owner, { reason: 'x' })
    expect(r.status).toBe(422)
    expect(r.body.error.message).toBe('cannot cancel a delivered order')
    const o = (await api('POST', '/orders', client, { lines: [{ productId: a.id, qty: 1 }] })).body.order
    expect((await api('POST', `/orders/${o.id}/cancel`, owner)).status).toBe(200)
    expect(db.prepare('SELECT cancel_reason FROM orders WHERE id = ?').get(o.id)).toEqual({ cancel_reason: 'cancelled' })
  })
  test('notes of only spaces are none; a delivery date sent empty is refused; a new product over the stock says what is there', async () => {
    const o = (await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 1 }], notes: '   ' })).body.order
    expect(o.notes).toBe('')
    expect((await api('PATCH', `/orders/${o.id}`, manager, { deliveryDate: null })).status).toBe(400)
    const short = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 1 }, { productId: b.id, qty: 1_000_000 }] })
    expect(short.status).toBe(409)
    expect(short.body.error.details.shortages).toEqual([expect.objectContaining({ product_id: b.id, requested: 1_000_000, available: b.available })])
    await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
  })

  test('a line from before list prices were kept: unchanged it keeps its price; either way its list price is what was paid', async () => {
    const o = (await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }] })).body.order
    db.prepare('UPDATE order_lines SET list_price = NULL, unit_price = 3 WHERE order_id = ?').run(o.id)
    const kept = await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 2 }] })
    expect(kept.status).toBe(200)
    const line = (pid: string) => db.prepare('SELECT unit_price, list_price, discount_pct FROM order_lines WHERE order_id = ? AND product_id = ?').get(o.id, pid)
    expect(line(a.id)).toMatchObject({ unit_price: 3, list_price: 3 })                 // kept as placed; the list price is what was paid
    expect(line(b.id)).toMatchObject({ list_price: 3 })                                  // priced from what was paid
    await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
  })

  test('a line placed under a volume deal keeps it when another line changes', async () => {
    const promo = (await api('POST', '/promotions', owner, { name: 'Two or more', productId: a.id, minQty: 2, discountPct: 10 })).body.promotion
    try {
      const o = (await api('POST', '/orders', manager, { businessId: shop.id, lines: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }] })).body.order
      await api('PATCH', `/promotions/${promo.id}`, owner, { active: false })
      expect((await api('PATCH', `/orders/${o.id}`, manager, { lines: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 3 }] })).status).toBe(200)
      const row = db.prepare('SELECT promotion_id, discount_pct FROM order_lines WHERE order_id = ? AND product_id = ?').get(o.id, a.id)
      expect(row).toEqual({ promotion_id: promo.id, discount_pct: 10 })
      await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })
    } finally { await api('DELETE', `/promotions/${promo.id}`, owner) }
  })

  test('an order that already has its driver keeps them at picking; a delivery exception that is not one is "none"', async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: a.id, qty: 1 }] })).body.order
    for (const [tok, step] of [[manager, 'approve'], [finance, 'invoice']] as const) expect((await api('POST', `/orders/${o.id}/${step}`, tok)).status).toBe(200)
    const andreu = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'andreu@leon.es')
    db.prepare('UPDATE orders SET driver_user_id = ? WHERE id = ?').run(andreu.user_id, o.id)
    expect((await api('POST', `/orders/${o.id}/pick`, wh)).status).toBe(200)
    expect(db.prepare('SELECT driver_user_id FROM orders WHERE id = ?').get(o.id)).toEqual({ driver_user_id: andreu.user_id })
    expect((await api('POST', `/orders/${o.id}/deliver`, owner, { exception: 'lost in space' })).status).toBe(200)
    expect(db.prepare('SELECT exception, signed_by_name FROM deliveries WHERE order_id = ?').get(o.id)).toEqual({ exception: 'none', signed_by_name: 'Signed on delivery' })
  })
})
