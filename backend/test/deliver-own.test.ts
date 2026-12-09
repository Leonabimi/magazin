// deliver-own.test.ts — who may confirm a delivery (POST /orders/:id/deliver):
// the order's own driver or the Owner (log.assign). Another driver or a
// Warehouse login is refused with NOT_YOUR_DELIVERY and nothing is written;
// an order no driver has yet goes to whoever delivers it; another
// workspace's order is not found.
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

describe('only the order\'s own driver, or the Owner, confirms its delivery', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, andreu: string, ivet: string
  let andreuId: string, product: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, andreu, ivet] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('ivet@leon.es', 'staff')])
    andreuId = (await api('GET', '/me', andreu)).body.user.id
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 40)
  })
  afterAll(async () => { await app?.close(); reseed() })

  /** An order out for delivery, given to Andreu by the Owner. */
  const outForAndreu = async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 2 }] })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    await api('POST', `/orders/${o.id}/pick`, wh)
    expect((await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: andreuId })).status).toBe(200)
    return o
  }
  /** What a delivery would have written for this order: proof, cash, returns and their credit note, empties, shop credit. */
  const traces = (orderId: string) => ({
    stage: db.prepare('SELECT stage FROM orders WHERE id = ?').get(orderId)?.stage,
    deliveries: db.prepare('SELECT COUNT(*) c FROM deliveries WHERE order_id = ?').get(orderId)?.c,
    payments: db.prepare('SELECT COUNT(*) c FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.order_id = ?').get(orderId)?.c,
    returns: db.prepare('SELECT COUNT(*) c FROM order_returns WHERE order_id = ?').get(orderId)?.c,
    creditNotes: db.prepare('SELECT COUNT(*) c FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE i.order_id = ?').get(orderId)?.c,
    empties: db.prepare('SELECT COUNT(*) c FROM empties_movements WHERE order_id = ?').get(orderId)?.c,
    events: db.prepare("SELECT COUNT(*) c FROM order_events WHERE order_id = ? AND kind = 'delivered'").get(orderId)?.c,
  })
  const shopCredits = () => db.prepare('SELECT COUNT(*) c FROM shop_credits').get()?.c

  test('another driver is refused, and nothing is written', async () => {
    const o = await outForAndreu()
    const creditsBefore = shopCredits()
    const r = await api('POST', `/orders/${o.id}/deliver`, ivet, {
      signedByName: 'Jordi', cashCollected: 999, returns: [{ sku: product.sku, qty: 1, reason: 'refused' }], emptiesReturned: { [product.id]: 2 } })
    expect(r.status).toBe(403)
    expect(r.body.error.code).toBe('NOT_YOUR_DELIVERY')
    expect(traces(o.id)).toEqual({ stage: 'delivery', deliveries: 0, payments: 0, returns: 0, creditNotes: 0, empties: 0, events: 0 })
    expect(shopCredits()).toBe(creditsBefore)
  })

  test('a Warehouse login and the General Manager are refused too', async () => {
    const o = await outForAndreu()
    for (const tok of [wh, manager]) {
      const r = await api('POST', `/orders/${o.id}/deliver`, tok, { signedByName: 'Jordi' })
      expect(r.status).toBe(403)
      expect(r.body.error.code).toBe('NOT_YOUR_DELIVERY')
    }
    expect(traces(o.id).stage).toBe('delivery')
  })

  test('the Owner gives the stop to another driver: the first one is refused, the new one delivers', async () => {
    const o = await outForAndreu()
    const ivetId = (await api('GET', '/me', ivet)).body.user.id
    expect((await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: ivetId })).status).toBe(200)
    expect((await api('POST', `/orders/${o.id}/deliver`, andreu, { signedByName: 'Jordi', cashCollected: 5 })).body.error.code).toBe('NOT_YOUR_DELIVERY')
    expect((await api('POST', `/orders/${o.id}/deliver`, ivet, { signedByName: 'Jordi', cashCollected: 5 })).status).toBe(200)
    const pay = db.prepare('SELECT p.recorded_by FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.order_id = ?').get(o.id)
    expect(pay?.recorded_by).toBe(ivetId)
  })

  test('the order\'s own driver delivers it, and the cash is theirs', async () => {
    const o = await outForAndreu()
    const r = await api('POST', `/orders/${o.id}/deliver`, andreu, { signedByName: 'Jordi', cashCollected: 5, returns: [{ sku: product.sku, qty: 1, reason: 'refused' }] })
    expect(r.status).toBe(200)
    expect(r.body.order.stage).toBe('delivered')
    expect(traces(o.id)).toMatchObject({ deliveries: 1, payments: 1, returns: 1, creditNotes: 1, events: 1 })
    const pay = db.prepare('SELECT p.recorded_by FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.order_id = ?').get(o.id)
    expect(pay?.recorded_by).toBe(andreuId)
  })

  test('the Owner may mark any delivery done', async () => {
    const o = await outForAndreu()
    expect((await api('POST', `/orders/${o.id}/deliver`, owner, { signedByName: 'Jordi' })).status).toBe(200)
    expect(traces(o.id).stage).toBe('delivered')
  })

  test('an order no driver has yet goes to whoever delivers it', async () => {
    const o = await outForAndreu()
    db.prepare('UPDATE orders SET driver_user_id = NULL WHERE id = ?').run(o.id)
    const ivetId = (await api('GET', '/me', ivet)).body.user.id
    expect((await api('POST', `/orders/${o.id}/deliver`, ivet, { signedByName: 'Jordi' })).status).toBe(200)
    expect(db.prepare('SELECT driver_user_id FROM orders WHERE id = ?').get(o.id)?.driver_user_id).toBe(ivetId)
  })

  test('the same delivery sent again by its driver is still accepted as done', async () => {
    const o = await outForAndreu()
    const body = { signedByName: 'Jordi', deliveredAt: new Date(Date.now() - 60_000).toISOString() }
    expect((await api('POST', `/orders/${o.id}/deliver`, andreu, body)).status).toBe(200)
    expect((await api('POST', `/orders/${o.id}/deliver`, andreu, body)).status).toBe(200)
    // Someone else sending it again is told it has moved on, as before.
    expect((await api('POST', `/orders/${o.id}/deliver`, ivet, body)).body.error.code).toBe('WRONG_STAGE')
  })

  test('another workspace\'s order is not found, not refused', async () => {
    const o = await outForAndreu()
    const other = (await api('POST', '/auth/signup', undefined, { email: `deliver-${Date.now()}@other.test`, password: 'secret-12', name: 'Bru', company: 'Beta SL' })).body
    expect(other.token).toBeTruthy()
    expect((await api('POST', `/orders/${o.id}/deliver`, other.token, { signedByName: 'x' })).status).toBe(404)
    expect(traces(o.id).stage).toBe('delivery')
  })
})
