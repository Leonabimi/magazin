// shop-credit.test.ts — money the distributor owes a shop (shop-credit.ts):
// goods returned after the shop had paid, a paid invoice voided or a paid order
// cancelled, cash above what was due at the door; then the credit used on the
// next invoice and the rest paid back, with the statement's running balance
// right through that whole sequence. Who may see and move it.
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
const login = async (email: string, portal: string, password = 'demo1234') => (await api('POST', '/auth/login', undefined, { email, password, portal })).body.token as string
const ok = async (p: Promise<{ status: number; body: Json }>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body }
const money = (n: number) => Math.round(n * 100) / 100
const local = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(t))

describe('shop credit', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string
  let product: Json, shop: Json, cremat: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 60)
    cremat = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    // A new shop, so its statement starts at zero and every line below is ours.
    shop = (await ok(api('POST', '/businesses', owner, { name: 'Bar Crèdit', city: 'Girona' }))).business
  })
  afterAll(async () => { await app?.close(); reseed() })

  const invoiced = async (qty: number) => {
    const o = (await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: product.id, qty }] }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, manager))
    const inv = (await ok(api('POST', `/orders/${o.id}/invoice`, finance))).invoice
    return { o, inv: (await ok(api('GET', `/invoices/${inv.id}`, finance))).invoice }
  }
  const pay = (inv: Json, amount: number, method = 'transfer') => api('POST', `/invoices/${inv.id}/payments`, finance, { amount, method })
  const credit = async () => (await ok(api('GET', `/businesses/${shop.id}/credit`, finance)))
  // businesses.balance is summed in SQL and drifts in the last digits (14.399999…); compare it in cents.
  const row = async () => { const b = (await ok(api('GET', `/businesses/${shop.id}`, owner))).business; return { ...b, balance: money(b.balance) } }
  const invoice = async (id: string) => (await ok(api('GET', `/invoices/${id}`, owner))).invoice
  const reserved = async () => (await ok(api('GET', `/products/${product.id}`, owner))).product.reserved
  let expected = 0   // the shop's credit as the sequence goes

  test('a prepaid shop gives goods back at delivery: the part it had paid for is its credit', async () => {
    const { o, inv } = await invoiced(4)
    await ok(pay(inv, inv.total))
    await ok(api('POST', `/orders/${o.id}/pick`, wh))
    const price = o.lines[0].price
    await ok(api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Pere', returns: [{ sku: o.lines[0].sku, qty: 1, reason: 'refused' }] }))
    const i = await invoice(inv.id)
    expect(i).toMatchObject({ status: 'paid', amount_paid: inv.total, amount_credited: price, balance: 0 })   // never a negative balance due
    expected = money(price)
    const c = await credit()
    expect(c.available).toBe(expected)
    expect(c.movements[0]).toMatchObject({ kind: 'return', amount: expected, invoice_code: inv.code, credit_note_code: i.returns[0].code, order_code: o.code })
    expect(await row()).toMatchObject({ balance: 0, credit: expected })   // owes nothing; we owe it the returned goods
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain(`Shop credit €${expected.toFixed(2)} for Bar Crèdit: goods returned on ${inv.code} were already paid`)
  })

  test('cancelling a paid order: the order is cancelled, its stock released, and what was paid is credit', async () => {
    const before = await reserved()
    const { o, inv } = await invoiced(2)
    await ok(pay(inv, inv.total))
    const r = await ok(api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'shop closed for a week' }))
    expect(r.order.stage).toBe('cancelled')
    expect(r.credited).toBe(inv.total)
    expect(await reserved()).toBe(before)
    const i = await invoice(inv.id)
    expect(i.status).toBe('void')
    expect(i.credit_note.reason).toBe(`order ${o.code} cancelled: shop closed for a week`)
    expected = money(expected + inv.total)
    expect((await credit()).movements[0]).toMatchObject({ kind: 'cancel', amount: inv.total, invoice_code: inv.code })
    expect(await row()).toMatchObject({ balance: 0, credit: expected })
  })

  test('voiding a part-paid invoice after delivery: void, the shop owes nothing for it, the paid part is credit', async () => {
    const { o, inv } = await invoiced(1)
    await ok(pay(inv, 5, 'cash'))
    await ok(api('POST', `/orders/${o.id}/pick`, wh))
    await ok(api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Pere' }))
    expect((await row()).balance).toBe(money(inv.total - 5))
    const v = await ok(api('POST', `/invoices/${inv.id}/void`, finance, { reason: 'wrong shop' }))
    expect(v).toMatchObject({ ok: true, orderCancelled: false, credited: 5, creditNote: { code: expect.stringMatching(/^CN-/) } })
    expect((await invoice(inv.id)).status).toBe('void')
    expected = money(expected + 5)
    expect(await row()).toMatchObject({ balance: 0, credit: expected })
  })

  let overpaidOrder: Json
  test('cash above what was due: a cash payment without an invoice, the shop\'s credit, and the driver\'s day counts it', async () => {
    const { o, inv } = await invoiced(1)
    overpaidOrder = o
    await ok(api('POST', `/orders/${o.id}/pick`, wh))
    const before = (await ok(api('GET', '/cash/mine', driver))).total
    expect((await api('POST', `/orders/${o.id}/deliver`, driver, { cashCollected: 'Infinity' })).status).toBe(400)
    const body = { signedByName: 'Pere', cashCollected: money(inv.total + 7.5), deliveredAt: new Date().toISOString() }
    await ok(api('POST', `/orders/${o.id}/deliver`, driver, body))
    expect(await invoice(inv.id)).toMatchObject({ status: 'paid', amount_paid: inv.total })
    const extra = db.prepare('SELECT * FROM payments WHERE order_id = ? AND invoice_id IS NULL').all(o.id) as Json[]
    expect(extra).toEqual([expect.objectContaining({ method: 'cash', amount: 7.5, business_id: shop.id, received_on: local(Date.now()) })])
    const mine = await ok(api('GET', '/cash/mine', driver))
    expect(mine.total).toBe(money(before + inv.total + 7.5))
    expect(mine.payments.filter((p: Json) => p.order_code === o.code).map((p: Json) => p.amount).sort()).toEqual([7.5, inv.total].sort())
    expected = money(expected + 7.5)
    expect((await credit()).movements[0]).toMatchObject({ kind: 'overpaid', amount: 7.5, order_code: o.code })
    // The phone sends the same delivery again (its answer was lost, or the outbox
    // retried): accepted as already done, and nothing is booked twice.
    const payments = () => db.prepare('SELECT COUNT(*) c FROM payments WHERE order_id = ? OR invoice_id = ?').get(o.id, inv.id)
    const booked = payments()
    const again = await api('POST', `/orders/${o.id}/deliver`, driver, body)
    expect([again.status, again.body.order.stage]).toEqual([200, 'delivered'])
    expect(payments()).toEqual(booked)
    expect((await credit()).available).toBe(expected)
  })

  let next: Json, used = 0
  test('Finance uses the credit on the next invoice: it is paid, the credit and what the shop owes go down', async () => {
    const qty = Math.ceil((expected + 40) / product.sale_price) + 1
    next = (await invoiced(qty)).inv
    expect(next.total).toBeGreaterThan(expected)
    const balance = (await row()).balance
    const over = await pay(next, money(expected + 1), 'credit')
    expect([over.status, over.body.error.code, over.body.error.details.available]).toEqual([422, 'NOT_ENOUGH_CREDIT', expected])
    expect((await pay(next, money(next.total + 1), 'credit')).status).toBe(400)   // more than is due
    const use = used = money(expected - 4)
    const r = await ok(pay(next, use, 'credit'))
    expect(r.invoice).toMatchObject({ amount_paid: use, credit_used: use, balance: money(next.total - use), status: 'open' })
    expected = 4
    expect(await row()).toMatchObject({ credit: 4, balance: money(balance - use) })
    const applied = (await credit()).movements[0]
    expect(applied).toMatchObject({ kind: 'applied', amount: -use, invoice_code: next.code })
    const p = db.prepare("SELECT * FROM payments WHERE invoice_id = ? AND method = 'credit'").get(next.id) as Json
    expect(db.prepare("SELECT payment_id, invoice_id FROM shop_credits WHERE kind = 'applied' AND invoice_id = ?").get(next.id)).toEqual({ payment_id: p.id, invoice_id: next.id })
    expect((await ok(api('GET', `/invoices/${next.id}`, finance))).payments).toEqual([expect.objectContaining({ method: 'credit', amount: use })])
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain(`Shop credit €${use.toFixed(2)} used on ${next.code} (Bar Crèdit)`)
  })

  test('the rest is paid back: the credit goes down; never more than the shop has', async () => {
    const over = await api('POST', `/businesses/${shop.id}/credit/refund`, finance, { amount: 4.01, method: 'cash' })
    expect([over.status, over.body.error.code]).toEqual([422, 'NOT_ENOUGH_CREDIT'])
    expect((await api('POST', `/businesses/${shop.id}/credit/refund`, finance, { amount: 0, method: 'cash' })).status).toBe(400)
    expect((await api('POST', `/businesses/${shop.id}/credit/refund`, finance, { amount: 1, method: 'cheque' })).status).toBe(400)
    const r = await ok(api('POST', `/businesses/${shop.id}/credit/refund`, finance, { amount: 3, method: 'cash', reference: 'R-1', note: 'paid at the office' }))
    expect(r.available).toBe(1)
    expect(r.movements[0]).toMatchObject({ kind: 'refund', amount: -3, method: 'cash', reference: 'R-1', note: 'paid at the office', by_name: expect.any(String) })
    expected = 1
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain('Shop credit €3.00 paid back to Bar Crèdit in cash')
  })

  test('the statement: each line with its running balance; a balance below zero is what we owe the shop', async () => {
    const today = local(Date.now())
    const s = (await ok(api('GET', `/businesses/${shop.id}/statement?from=2000-01-01&to=${today}`, finance))).statement
    expect(s.opening).toBe(0)
    let bal = 0
    for (const l of s.lines) { bal = money(bal + l.debit - l.credit); expect(l.balance).toBe(bal) }
    expect(s.closing).toBe(bal)
    // What the shop owes, less what we owe it.
    const b = await row()
    expect(s.closing).toBe(money(b.balance - b.credit))
    expect(s.lines.find((l: Json) => l.kind === 'credit_applied')).toMatchObject({ ref: next.code, method: 'credit', debit: 0, credit: 0, amount: used })
    expect(s.lines.find((l: Json) => l.kind === 'refund')).toMatchObject({ debit: 3, credit: 0, method: 'cash', ref: 'R-1' })
    expect(s.lines.find((l: Json) => l.kind === 'payment' && l.credit === 7.5)).toMatchObject({ method: 'cash', ref: overpaidOrder.code })
    expect(s.lines.some((l: Json) => l.kind === 'payment' && l.method === 'credit')).toBe(false)   // credit is not money received
    // Pay the rest of the last invoice: the shop owes nothing and is 1.00 in credit.
    await ok(pay(next, (await invoice(next.id)).balance))
    const end = (await ok(api('GET', `/businesses/${shop.id}/statement?from=2000-01-01&to=${today}`, finance))).statement
    expect(end.closing).toBe(-1)
  })

  test('who may see and move it: Finance and the owner; a manager only looks; drivers, the warehouse and other shops not', async () => {
    for (const tok of [driver, wh, manager, client]) expect((await api('POST', `/businesses/${shop.id}/credit/refund`, tok, { amount: 0.5, method: 'cash' })).status).toBe(403)
    expect((await api('POST', `/invoices/${next.id}/payments`, manager, { amount: 0.5, method: 'credit' })).status).toBe(403)
    expect((await api('POST', `/invoices/${next.id}/payments`, driver, { amount: 0.5, method: 'credit' })).status).toBe(403)
    for (const tok of [driver, wh]) expect((await api('GET', `/businesses/${shop.id}/credit`, tok)).status).toBe(403)
    expect((await ok(api('GET', `/businesses/${shop.id}/credit`, manager))).available).toBe(1)
    // A shop reads its own credit, never another's.
    expect((await api('GET', `/businesses/${shop.id}/credit`, client)).status).toBe(404)
    expect((await ok(api('GET', `/businesses/${cremat.id}/credit`, client))).available).toBe(0)
    expect((await api('GET', `/businesses/${cremat.id}/credit`, finance)).status).toBe(200)
    expect((await api('GET', '/businesses/nope/credit', finance)).status).toBe(404)
  })

  test("the shop's own login sees its credit, without Finance's notes", async () => {
    await ok(api('POST', `/businesses/${shop.id}/contacts`, owner, { email: 'pere@barcredit.cat', password: 'credit-1234' }))
    const own = await login('pere@barcredit.cat', 'client', 'credit-1234')
    const c = await ok(api('GET', `/businesses/${shop.id}/credit`, own))
    expect(c.available).toBe(1)
    expect(c.movements.find((m: Json) => m.kind === 'refund')).not.toHaveProperty('note')
    expect(c.movements.every((m: Json) => !('by_name' in m))).toBe(true)
    expect((await ok(api('GET', '/businesses', own))).businesses[0]).toMatchObject({ id: shop.id, credit: 1 })
    expect((await api('POST', `/businesses/${shop.id}/credit/refund`, own, { amount: 1, method: 'cash' })).status).toBe(403)
  })

  test("another workspace gets 404 for this shop's credit and invoices", async () => {
    const other = (await api('POST', '/auth/signup', undefined, { email: `cr-${Date.now()}@t.test`, password: 'secret-12', name: 'Ana', company: 'Alpha' })).body.token
    expect((await api('GET', `/businesses/${shop.id}/credit`, other)).status).toBe(404)
    expect((await api('POST', `/businesses/${shop.id}/credit/refund`, other, { amount: 1, method: 'cash' })).status).toBe(404)
    expect((await api('POST', `/invoices/${next.id}/payments`, other, { amount: 1, method: 'credit' })).status).toBe(404)
    expect((await credit()).available).toBe(1)
  })

  test('the ledger is never changed or removed, only added to', () => {
    expect(() => db.prepare('UPDATE shop_credits SET amount = 1000').run()).toThrow(/append-only/)
    expect(() => db.prepare('DELETE FROM shop_credits').run()).toThrow(/append-only/)
    const ws = (db.prepare('SELECT workspace_id FROM businesses WHERE id = ?').get(shop.id) as Json).workspace_id
    expect(() => db.prepare("INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, on_date) VALUES ('x', ?, ?, 5, 'refund', '2026-01-01')").run(ws, shop.id)).toThrow(/CHECK/)
  })
})
