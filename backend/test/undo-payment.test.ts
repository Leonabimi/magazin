// undo-payment.test.ts — a payment booked by mistake is undone (payments.ts →
// undoPayment), never deleted: the invoice and the order owe it again, the
// statement, the activity log and the order's events show it, and shop credit
// used for it comes back. Who may: Finance on the day it was recorded, the
// Owner later; door cash until Finance counts the driver's day. Refused: no
// reason, twice, a cancelled invoice, cash on a fiscal receipt, the wrong role
// or another workspace.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { checkIntegrity } from '../src/integrity.ts'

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
const ok = async (p: Promise<{ status: number; body: Json }>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body }
const refused = async (p: Promise<{ status: number; body: Json }>, status: number, code?: string) => {
  const r = await p
  expect([r.status, code ? r.body.error?.code : undefined], JSON.stringify(r.body)).toEqual([status, code])
}
const money = (n: number) => Math.round(n * 100) / 100
const local = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(t))

describe('undoing a payment', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string
  let product: Json, cremat: Json, driverId: string
  const today = local(Date.now())
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 40)
    cremat = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    driverId = (db.prepare("SELECT id FROM users WHERE email = 'andreu@leon.es'").get() as Json).id
  })
  afterAll(async () => { await app?.close(); reseed() })

  const invoiced = async () => {
    const o = (await ok(api('POST', '/orders', owner, { businessId: cremat.id, lines: [{ productId: product.id, qty: 1 }] }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, manager))
    const inv = (await ok(api('POST', `/orders/${o.id}/invoice`, finance))).invoice
    return { o, inv: (await ok(api('GET', `/invoices/${inv.id}`, finance))).invoice }
  }
  const pay = async (inv: Json, method = 'transfer', amount = inv.total) =>
    (await ok(api('POST', `/invoices/${inv.id}/payments`, finance, { amount, method }))).invoice
  const paymentsOf = async (invId: string, tok = finance) => (await ok(api('GET', `/invoices/${invId}`, tok))).payments
  const undo = (paymentId: string, reason: unknown, tok = finance) => api('POST', `/payments/${paymentId}/undo`, tok, { reason })
  const balance = () => (db.prepare('SELECT balance FROM businesses WHERE id = ?').get(cremat.id) as Json).balance
  const amountDue = async (orderId: string) => (await ok(api('GET', `/orders/${orderId}`, owner))).order.amount_due
  const statement = async () => (await ok(api('GET', `/businesses/${cremat.id}/statement?from=2000-01-01&to=${today}`, finance))).statement

  let order: Json, inv: Json, payment: Json
  test('Finance undoes a transfer booked today: the invoice and the order owe it again; the row stays, marked', async () => {
    ;({ o: order, inv } = await invoiced())
    const before = balance()
    expect((await pay(inv)).status).toBe('paid')
    expect(await amountDue(order.id)).toBe(0)
    ;[payment] = await paymentsOf(inv.id)
    expect(payment).toMatchObject({ amount: inv.total, undone_on: null, undo_blocked: null })

    const r = await ok(undo(payment.id, 'booked on the wrong shop'))
    expect(r.invoice).toMatchObject({ status: 'open', amount_paid: 0, balance: inv.total })
    expect(await amountDue(order.id)).toBe(inv.total)
    expect(balance()).toBe(money(before))
    expect(await paymentsOf(inv.id)).toEqual([expect.objectContaining({
      id: payment.id, amount: inv.total, undone_on: today, undo_reason: 'booked on the wrong shop', undone_by: expect.any(String), undo_blocked: 'ALREADY_UNDONE' })])
    // Never deleted.
    expect(db.prepare('SELECT COUNT(*) n FROM payments WHERE id = ?').get(payment.id)).toEqual({ n: 1 })
    // The order's events (the apps' delta sync) and the activity log.
    const ev = db.prepare("SELECT payload FROM order_events WHERE order_id = ? AND kind = 'payment_undone'").get(order.id) as Json
    expect(JSON.parse(ev.payload)).toMatchObject({ invoice: inv.code, amount: inv.total, method: 'transfer', reason: 'booked on the wrong shop' })
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain(`Payment €${inv.total.toFixed(2)} on ${inv.code} (Bar Cremat) undone: booked on the wrong shop`)
  })

  test('the statement keeps the payment and adds "payment undone" on the day of the undo', async () => {
    const s = await statement()
    const mine = s.lines.filter((l: Json) => l.ref === inv.code || l.code === inv.code)
    expect(mine.map((l: Json) => [l.kind, l.debit, l.credit])).toEqual([
      ['invoice', inv.total, 0], ['payment', 0, inv.total], ['payment_undone', inv.total, 0]])
    let bal = s.opening
    for (const l of s.lines) { bal = money(bal + l.debit - l.credit); expect(l.balance).toBe(bal) }
  })

  test('refused: no reason, twice, no such payment, the wrong role, another workspace', async () => {
    const { inv: other } = await invoiced()
    await pay(other)
    const [p] = await paymentsOf(other.id)
    await refused(undo(p.id, ''), 400)
    await refused(undo(p.id, '  x '), 400)
    await refused(undo(payment.id, 'again'), 409, 'ALREADY_UNDONE')
    await refused(undo('nope', 'typo'), 404)
    for (const tok of [manager, wh, driver, client]) await refused(undo(p.id, 'typo', tok), 403)
    const B = (await api('POST', '/auth/signup', undefined, { email: `b-${Date.now()}@t.test`, password: 'secret-12', name: 'Bru', company: 'Beta Distribució' })).body
    await refused(undo(p.id, 'typo', B.token), 404)
    expect((await ok(api('GET', `/invoices/${other.id}`, finance))).invoice.status).toBe('paid')
  })

  test('the next day only the Owner can undo it; Finance sees why not', async () => {
    const { inv: old } = await invoiced()
    await pay(old)
    const [p] = await paymentsOf(old.id)
    db.prepare("UPDATE payments SET created_at = datetime('now', '-2 days'), received_on = date('now', '-2 days') WHERE id = ?").run(p.id)
    expect((await paymentsOf(old.id))[0].undo_blocked).toBe('UNDO_TOO_LATE')
    expect((await paymentsOf(old.id, owner))[0].undo_blocked).toBe(null)
    await refused(undo(p.id, 'cheque bounced'), 422, 'UNDO_TOO_LATE')
    expect((await ok(undo(p.id, 'cheque bounced', owner))).invoice.status).toBe('open')
  })

  test('a payment from shop credit gives the credit back', async () => {
    // A paid invoice cancelled: what was paid becomes credit.
    const { inv: a } = await invoiced()
    await pay(a)
    await ok(api('POST', `/invoices/${a.id}/void`, finance, { reason: 'wrong price' }))
    const credit = async () => ok(api('GET', `/businesses/${cremat.id}/credit`, finance))
    const had = (await credit()).available
    expect(had).toBeGreaterThanOrEqual(a.total)
    // A payment on a cancelled invoice can't be undone: it is shop credit already.
    const [onVoid] = await paymentsOf(a.id)
    expect(onVoid.undo_blocked).toBe('INVOICE_VOID')
    await refused(undo(onVoid.id, 'typo'), 422, 'INVOICE_VOID')

    const { inv: b } = await invoiced()
    const used = Math.min(had, b.total)
    expect((await pay(b, 'credit', used)).credit_used).toBe(used)
    expect((await credit()).available).toBe(money(had - used))
    const [p] = await paymentsOf(b.id)
    const r = await ok(undo(p.id, 'should have been paid in cash'))
    expect(r.invoice).toMatchObject({ amount_paid: 0, credit_used: 0, balance: b.total })
    const c = await credit()
    expect(c.available).toBe(money(had))
    expect(c.movements[0]).toMatchObject({ kind: 'unapplied', amount: used, invoice_code: b.code, note: 'should have been paid in cash' })
    // The statement: the credit used and given back, neither moves the balance.
    const lines = (await statement()).lines.filter((l: Json) => l.ref === b.code || l.code === b.code)
    expect(lines.map((l: Json) => [l.kind, l.debit, l.credit, l.amount])).toEqual([
      ['invoice', b.total, 0, undefined], ['credit_applied', 0, 0, used], ['payment_undone', 0, 0, used]])
  })

  test('door cash: undone until Finance counts the driver\'s day, then refused', async () => {
    const cashDay = async () => (await ok(api('GET', '/cash/mine', driver))).total
    const delivered = async () => {
      const { o, inv: i } = await invoiced()
      await ok(api('POST', `/orders/${o.id}/pick`, wh))
      await ok(api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Joan', cashCollected: i.total }))
      return { o, i, p: (await paymentsOf(i.id))[0] }
    }
    const before = await cashDay()
    const first = await delivered()
    expect(await cashDay()).toBe(money(before + first.i.total))
    // Recorded at the door days ago is fine too: the driver's day decides, not the same-day rule.
    db.prepare("UPDATE payments SET created_at = datetime('now', '-1 days') WHERE id = ?").run(first.p.id)
    expect(first.p.undo_blocked).toBe(null)
    await ok(undo(first.p.id, 'the shop paid by transfer, not cash'))
    expect(await cashDay()).toBe(before)
    expect(await amountDue(first.o.id)).toBe(first.i.total)

    const second = await delivered()
    await ok(api('POST', '/cash/drivers/confirm', finance, { driverId, day: today, counted: money(before + second.i.total) }))
    expect((await paymentsOf(second.i.id))[0].undo_blocked).toBe('CASH_COUNTED')
    await refused(undo(second.p.id, 'typo'), 422, 'CASH_COUNTED')
    await refused(undo(second.p.id, 'typo', owner), 422, 'CASH_COUNTED')
  })

  test("the shop's own invoice shows the undo, without Finance's reason or the undo rules", async () => {
    const [p] = await paymentsOf(inv.id, client)
    expect(p).toMatchObject({ id: payment.id, undone_on: today })
    expect(p.undo_reason).toBeUndefined()
    expect(p.undone_by).toBeUndefined()
    expect(p.undo_blocked).toBeUndefined()
    const s = (await ok(api('GET', `/businesses/${cremat.id}/statement?from=2000-01-01&to=${today}`, client))).statement
    expect(s.lines.some((l: Json) => l.kind === 'payment_undone' && l.ref === inv.code)).toBe(true)
  })

  test('cash printed on a fiscal receipt is refused: the receipt is cancelled instead', async () => {
    await ok(api('PATCH', '/workspace', owner, { country: 'XK', vatNumber: '330123456', fiscalUnit: '01', fiscalPos: '01' }))
    await ok(api('PATCH', '/workspace', owner, { fiscalMode: 'test' }))
    await ok(api('PATCH', `/businesses/${cremat.id}`, owner, { kind: 'consumer' }))
    const { o, inv: i } = await invoiced()
    await ok(api('POST', `/orders/${o.id}/pick`, wh))
    await ok(api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Besnik', cashCollected: i.total }))
    expect((await ok(api('GET', `/fiscal/receipts?orderId=${o.id}`, owner))).receipts).toHaveLength(1)
    const [p] = await paymentsOf(i.id)
    expect(p.undo_blocked).toBe('RECEIPT_PRINTED')
    await refused(undo(p.id, 'typo', owner), 422, 'RECEIPT_PRINTED')
  })

  test('after all these undos the stored numbers still agree (npm run db:check)', async () => {
    // An undone payment stays on its invoice, marked: it must not count as paid.
    // (Only the invoices these tests undid payments on: the fixture's own rows are seeded.)
    const undone = db.prepare('SELECT DISTINCT i.workspace_id AS ws, i.code FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.undone_at IS NOT NULL').all() as Json[]
    expect(undone.length).toBeGreaterThan(2)
    const codes = new Set(undone.map((r) => r.code))
    expect(checkIntegrity(undone[0].ws).filter((p) => codes.has(p.ref))).toEqual([])
  })
})
