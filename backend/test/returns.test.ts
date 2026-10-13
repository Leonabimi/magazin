// returns.test.ts — goods given back at delivery (returns.ts): the credit note
// issued with the delivery, cash against what the shop kept, the warehouse
// check that puts refused goods back into stock, a fully refused order, empties,
// and who may see and check what.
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
const money = (n: number) => Math.round(n * 100) / 100

describe('returns at delivery', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string
  let a: Json, b: Json, biz: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    ;[a, b] = (await api('GET', '/products', owner)).body.products.filter((p: Json) => p.available > 20)
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'Bar Cremat')
  })
  afterAll(async () => { await app?.close(); reseed() })

  /** An order taken to "out for delivery"; returns the order and its invoice. */
  const outForDelivery = async (lines: { productId: string; qty: number }[]) => {
    const o = (await api('POST', '/orders', client, { lines })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    const inv = (await api('POST', `/orders/${o.id}/invoice`, finance)).body.invoice
    await api('POST', `/orders/${o.id}/pick`, wh)
    return { o: (await api('GET', `/orders/${o.id}`, owner)).body.order, inv }
  }
  const invoice = async (id: string) => (await api('GET', `/invoices/${id}`, owner)).body.invoice
  const stock = async (id: string) => (await api('GET', `/products/${id}`, owner)).body.product.on_hand
  const balance = async () => (await api('GET', `/businesses/${biz.id}`, owner)).body.business.balance

  let order: Json, inv: Json, returned: Json[]
  test('the driver records returns: a credit note covers them, the cash pays what the shop kept, and cash above that is its credit', async () => {
    ;({ o: order, inv } = await outForDelivery([{ productId: a.id, qty: 10 }, { productId: b.id, qty: 4 }]))
    const la = order.lines.find((l: Json) => l.sku === a.sku), lb = order.lines.find((l: Json) => l.sku === b.sku)
    const credit = money(la.price * 3 + lb.price * 1)
    const before = await balance()
    const r = await api('POST', `/orders/${order.id}/deliver`, driver, {
      signedByName: 'Jordi', cashCollected: order.total,   // the whole order, before the returns were counted
      returns: [{ sku: a.sku, qty: 2, reason: 'refused' }, { sku: a.sku, qty: 1, reason: 'damaged' }, { sku: b.sku, qty: 1, reason: 'expired' }, { sku: b.sku, qty: 0, reason: 'wrong' }],
    })
    expect(r.status).toBe(200)
    expect(r.body.order.stage).toBe('delivered')
    const i = await invoice(inv.id)
    expect(i.amount_credited).toBe(credit)
    expect(i.amount_paid).toBe(money(order.total - credit))          // the invoice gets what is due
    expect((await api('GET', `/businesses/${biz.id}/credit`, finance)).body.available).toBe(credit)   // the rest is the shop's credit
    expect(i).toMatchObject({ status: 'paid', balance: 0, credit_note: null })
    expect(i.returns).toEqual([expect.objectContaining({ code: expect.stringMatching(/^CN-\d{4}-\d{5}$/), total: credit })])
    expect(await balance()).toBe(money(before - order.total))       // invoiced, then credited and paid

    const cn = (await api('GET', `/credit-notes/${i.returns[0].id}`, owner)).body
    expect(cn.creditNote).toMatchObject({ kind: 'return', invoice_code: inv.code, total: credit })
    expect(cn.lines.map((l: Json) => [l.sku, l.qty])).toEqual([[a.sku, 3], [b.sku, 1]])  // one line per product
    expect((await api('GET', '/fiscal/journal', owner)).body.journal.ok).toBe(true)
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain(`Order ${order.code}: 4 items returned at delivery`)
  })

  test('nothing goes back into stock until the warehouse checks the truck', async () => {
    returned = (await api('GET', '/returns?open=1', wh)).body.returns
    expect(returned.map((x: Json) => [x.sku, x.qty, x.reason, x.restock])).toEqual(expect.arrayContaining([
      [a.sku, 2, 'refused', true], [a.sku, 1, 'damaged', false], [b.sku, 1, 'expired', false]]))
    expect(returned).toHaveLength(3)
    expect(returned[0]).toMatchObject({ order_code: order.code, business_name: 'Bar Cremat', received_at: null, credit_note_code: expect.stringMatching(/^CN-/), recorded_by_name: expect.any(String) })
    expect(await stock(a.id)).toBe(a.on_hand - 10)
  })

  test('refused goods go back into stock with a movement; damaged ones do not; a short count shows as missing', async () => {
    const refused = returned.find((x: Json) => x.reason === 'refused')
    const damaged = returned.find((x: Json) => x.reason === 'damaged')
    expect((await api('POST', `/returns/${refused.id}/receive`, driver, {})).status).toBe(403)
    expect((await api('POST', `/returns/${refused.id}/receive`, client, {})).status).toBe(403)
    expect((await api('POST', `/returns/${refused.id}/receive`, wh, { qty: 3 })).status).toBe(400)
    expect((await api('POST', `/returns/${refused.id}/receive`, wh, { qty: 1 })).status).toBe(200)
    expect(await stock(a.id)).toBe(a.on_hand - 10 + 1)
    const mv = db.prepare("SELECT on_hand_delta, ref_id FROM inventory_movements WHERE product_id = ? AND kind = 'return'").all(a.id)
    expect(mv).toEqual([{ on_hand_delta: 1, ref_id: order.id }])
    const again = await api('POST', `/returns/${refused.id}/receive`, wh, {})
    expect([again.status, again.body.error.code]).toEqual([409, 'ALREADY_CHECKED'])
    expect((await api('POST', `/returns/${damaged.id}/receive`, manager, {})).status).toBe(200)
    expect(await stock(a.id)).toBe(a.on_hand - 10 + 1)              // written off, not restocked
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain('1 missing')
    expect(JSON.stringify((await api('GET', '/activity', wh)).body)).toContain('Return checked for')   // the warehouse sees its own checks
    const all = (await api('GET', '/returns', owner)).body.returns
    expect(all.find((x: Json) => x.id === refused.id)).toMatchObject({ received_qty: 1, received_by_name: expect.any(String) })
    expect((await api('GET', '/returns?open=1', wh)).body.returns).toHaveLength(1)
  })

  test('a bad return refuses the whole delivery, which stays out for delivery', async () => {
    const { o } = await outForDelivery([{ productId: a.id, qty: 2 }])
    for (const returns of [[{ sku: 'NOPE', qty: 1, reason: 'refused' }], [{ sku: a.sku, qty: 3, reason: 'refused' }],
      [{ sku: a.sku, qty: 1, reason: 'lost' }], [{ sku: a.sku, qty: 1.5, reason: 'refused' }], 'all of it']) {
      expect((await api('POST', `/orders/${o.id}/deliver`, driver, { returns })).status).toBe(400)
    }
    expect((await api('GET', `/orders/${o.id}`, owner)).body.order.stage).toBe('delivery')
    expect((await api('POST', `/orders/${o.id}/deliver`, driver, { returns: [] })).status).toBe(200)
  })

  test('a fully refused order cancels its invoice through the credit note, and the sales book shows it', async () => {
    const { o, inv: full } = await outForDelivery([{ productId: b.id, qty: 2 }])
    full.total = o.total
    const before = await balance()
    const credit = async () => (await api('GET', `/businesses/${biz.id}/credit`, finance)).body.available
    const creditBefore = await credit()
    await api('POST', `/orders/${o.id}/deliver`, driver, { cashCollected: 50, returns: [{ sku: b.sku, qty: 2, reason: 'refused' }] })
    const i = await invoice(full.id)
    expect(i).toMatchObject({ status: 'void', balance: 0, amount_paid: 0, amount_credited: full.total })
    expect(await balance()).toBe(money(before - full.total))
    expect(await credit()).toBe(money(creditBefore + 50))            // cash for goods all sent back: the shop's credit
    expect((await api('POST', `/invoices/${full.id}/payments`, finance, { amount: 1 })).status).toBe(422)
    const month = i.issue_date.slice(0, 7)
    const rows = (await api('GET', `/fiscal/sales-book?month=${month}`, finance)).body.salesBook.rows
    expect(rows.find((r: Json) => r.code === i.returns[0].code)).toMatchObject({ kind: 'credit_note', ref: full.code, total: -full.total })
  })

  test('an invoice with returns cannot also be cancelled in full', async () => {
    const { o, inv: part } = await outForDelivery([{ productId: a.id, qty: 3 }])
    part.total = o.total
    await api('POST', `/orders/${o.id}/deliver`, driver, { returns: [{ sku: a.sku, qty: 1, reason: 'wrong' }] })
    const r = await api('POST', `/invoices/${part.id}/void`, finance, { reason: 'mistake' })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('INVOICE_HAS_RETURNS')
    const i = await invoice(part.id)
    expect(i.status).toBe('open')
    expect(i.balance).toBe(money(part.total - i.amount_credited))
    expect((await api('POST', `/invoices/${part.id}/payments`, finance, { amount: i.balance + 1 })).status).toBe(400)
    expect((await api('POST', `/invoices/${part.id}/payments`, finance, { amount: i.balance })).body.invoice.status).toBe('paid')
  })

  test('returned crates never count as empties the shop holds', async () => {
    await api('PATCH', `/products/${a.id}`, owner, { returnable: true, deposit: 2 })
    const { o } = await outForDelivery([{ productId: a.id, qty: 5 }])
    await api('POST', `/orders/${o.id}/deliver`, driver, { returns: [{ sku: a.sku, qty: 2, reason: 'refused' }] })
    const m = (await api('GET', `/empties/history?businessId=${biz.id}&productId=${a.id}`, owner)).body.movements
    expect(m[0]).toMatchObject({ kind: 'delivered', qty: 3 })
  })

  test('a shop sees only its own returns; a month narrows the list', async () => {
    const mine = (await api('GET', `/returns?businessId=someone-else`, client)).body.returns
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((x: Json) => x.business_id === biz.id)).toBe(true)
    const month = new Date().toISOString().slice(0, 7)
    expect((await api('GET', `/returns?month=${month}`, owner)).body.returns.length).toBe((await api('GET', '/returns', owner)).body.returns.length)
    expect((await api('GET', '/returns?month=2001-01', owner)).body.returns).toEqual([])
    expect((await api('GET', '/returns?month=nope', owner)).status).toBe(400)
  })

  test("another workspace's return answers 404", async () => {
    const other = (await api('POST', '/auth/signup', undefined, { email: `ret-${Date.now()}@t.test`, password: 'secret-12', name: 'Ana', company: 'Alpha' })).body.token
    expect((await api('POST', `/returns/${returned[1].id}/receive`, other, {})).status).toBe(404)
    expect((await api('GET', '/returns', other)).body.returns).toEqual([])
  })
})
