// credit-correction.test.ts — door cash entered by mistake (shop-credit.ts →
// correctOverpaid): the driver typed more than they took, so the shop's credit
// and the driver's cash for that day were too high. Finance takes it back with a
// reason: the credit, the driver's day (counted or not) and the statement follow;
// only door cash, never more than is left or than the shop still has; who may;
// and a ledger made before corrections existed is rebuilt with its rows.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db, migrate } from '../src/db.ts'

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
const money = (n: number) => Math.round(n * 100) / 100
const local = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(t))

describe('correcting door cash entered by mistake', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string
  let product: Json, shop: Json, cremat: Json, driverId: string
  const today = local(Date.now())
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 20)
    cremat = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    shop = (await ok(api('POST', '/businesses', owner, { name: 'Bar Errada', city: 'Reus' }))).business
    driverId = (db.prepare("SELECT id FROM users WHERE email = 'andreu@leon.es'").get() as Json).id
  })
  afterAll(async () => { await app?.close(); reseed() })

  const invoiced = async () => {
    const o = (await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: product.id, qty: 1 }] }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, manager))
    const inv = (await ok(api('POST', `/orders/${o.id}/invoice`, finance))).invoice
    return { o, inv: (await ok(api('GET', `/invoices/${inv.id}`, finance))).invoice }
  }
  const credit = async () => ok(api('GET', `/businesses/${shop.id}/credit`, finance))
  const day = async () => (await ok(api('GET', `/cash/drivers?day=${today}`, finance))).days.find((d: Json) => d.driverId === driverId)
  const correct = (body: Json, tok = finance, bizId = shop.id) => api('POST', `/businesses/${bizId}/credit/correct`, tok, body)

  let order: Json, inv: Json, overpaid: Json, takenBefore = 0
  test('the driver types 900 too much: it is the shop\'s credit, and Finance\'s count shows 900 short', async () => {
    ;({ o: order, inv } = await invoiced())
    await ok(api('POST', `/orders/${order.id}/pick`, wh))
    takenBefore = (await ok(api('GET', '/cash/mine', driver))).total
    await ok(api('POST', `/orders/${order.id}/deliver`, driver, { signedByName: 'Joan', cashCollected: money(inv.total + 900) }))
    overpaid = (await credit()).movements.find((m: Json) => m.kind === 'overpaid')
    expect(overpaid).toMatchObject({ amount: 900, order_code: order.code, correctable: 900 })
    // Finance counts what the driver really has: the order's total, not 900 more.
    const real = money(takenBefore + inv.total)
    await ok(api('POST', '/cash/drivers/confirm', finance, { driverId, day: today, counted: real }))
    expect(await day()).toMatchObject({ total: money(real + 900), expected: money(real + 900), counted: real, difference: -900 })
  })

  test('refused: not door cash, no reason, nothing to take, more than is left, another shop\'s credit, no such credit', async () => {
    // A paid invoice cancelled: credit, but not door cash.
    const { o, inv: other } = await invoiced()
    await ok(api('POST', `/invoices/${other.id}/payments`, finance, { amount: other.total, method: 'transfer' }))
    await ok(api('POST', `/orders/${o.id}/cancel`, manager, { reason: 'test' }))
    const cancel = (await credit()).movements.find((m: Json) => m.kind === 'cancel')
    expect(cancel.correctable).toBeUndefined()
    const notDoor = await correct({ creditId: cancel.id, amount: 1, note: 'not door cash' })
    expect([notDoor.status, notDoor.body.error.code]).toEqual([422, 'NOT_DOOR_CASH'])
    expect((await correct({ creditId: overpaid.id, amount: 900, note: '' })).status).toBe(400)
    expect((await correct({ creditId: overpaid.id, amount: 0, note: 'typed 1000' })).status).toBe(400)
    expect((await correct({ creditId: overpaid.id, amount: 'Infinity', note: 'typed 1000' })).status).toBe(400)
    const tooMuch = await correct({ creditId: overpaid.id, amount: 900.01, note: 'typed 1000' })
    expect([tooMuch.status, tooMuch.body.error.code, tooMuch.body.error.details.left]).toEqual([422, 'CORRECTION_TOO_LARGE', 900])
    expect((await correct({ creditId: overpaid.id, amount: 1, note: 'typed 1000' }, finance, cremat.id)).status).toBe(404)
    expect((await correct({ creditId: 'nope', amount: 1, note: 'typed 1000' })).status).toBe(404)
    expect(db.prepare("SELECT COUNT(*) n FROM shop_credits WHERE kind = 'correction'").get()).toEqual({ n: 0 })
  })

  test('who may: Finance and the owner; never the manager, the warehouse, the driver or a shop', async () => {
    for (const tok of [manager, wh, driver, client]) expect((await correct({ creditId: overpaid.id, amount: 1, note: 'typed 1000' }, tok)).status).toBe(403)
  })

  test('Finance takes 899 back: the credit, the driver\'s day and its count, the statement and the feed follow', async () => {
    const before = (await credit()).available
    const r = await ok(correct({ creditId: overpaid.id, amount: 899, note: 'typed 1000 for 100' }))
    expect(r.available).toBe(money(before - 899))
    expect(r.movements[0]).toMatchObject({ kind: 'correction', amount: -899, order_code: order.code, note: 'typed 1000 for 100', by_name: expect.any(String) })
    expect(r.movements.find((m: Json) => m.id === overpaid.id).correctable).toBe(1)
    // The driver's day: 899 less; the count stays, compared with the corrected total.
    const real = money(takenBefore + inv.total)
    expect(await day()).toMatchObject({ total: money(real + 1), expected: money(real + 1), counted: real, difference: -1 })
    const mine = await ok(api('GET', '/cash/mine', driver))
    expect(mine.payments.filter((p: Json) => p.order_code === order.code).map((p: Json) => p.amount).sort()).toEqual([1, inv.total].sort())
    // The payment as booked is untouched: the correction is its own row.
    expect(db.prepare('SELECT amount FROM payments WHERE order_id = ? AND invoice_id IS NULL').get(order.id)).toEqual({ amount: 900 })
    const s = (await ok(api('GET', `/businesses/${shop.id}/statement?from=2000-01-01&to=${today}`, finance))).statement
    expect(s.lines.find((l: Json) => l.kind === 'correction')).toMatchObject({ debit: 899, credit: 0, ref: order.code })
    let bal = 0
    for (const l of s.lines) { bal = money(bal + l.debit - l.credit); expect(l.balance).toBe(bal) }
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain(`Shop credit €899.00 for Bar Errada taken back: cash on ${order.code} was entered by mistake — typed 1000 for 100`)
  })

  test('the last euro: then nothing is left to correct, and the payment leaves the driver\'s list', async () => {
    const again = await correct({ creditId: overpaid.id, amount: 2, note: 'the rest' })
    expect([again.status, again.body.error.code]).toEqual([422, 'CORRECTION_TOO_LARGE'])
    const r = await ok(correct({ creditId: overpaid.id, amount: 1, note: 'the rest' }))
    expect(r.movements.find((m: Json) => m.id === overpaid.id).correctable).toBe(0)
    const real = money(takenBefore + inv.total)
    expect(await day()).toMatchObject({ total: real, expected: real, counted: real, difference: 0 })
    expect((await ok(api('GET', '/cash/mine', driver))).payments.filter((p: Json) => p.order_code === order.code).map((p: Json) => p.amount)).toEqual([inv.total])
  })

  test("the shop's own view: the correction, without Finance's note or what is left to correct", async () => {
    await ok(api('POST', `/businesses/${shop.id}/contacts`, owner, { email: 'anna@barerrada.cat', password: 'errada-1234' }))
    const own = (await api('POST', '/auth/login', undefined, { email: 'anna@barerrada.cat', password: 'errada-1234', portal: 'client' })).body.token
    const c = await ok(api('GET', `/businesses/${shop.id}/credit`, own))
    const mv = c.movements.find((m: Json) => m.kind === 'correction')
    expect(mv).toMatchObject({ amount: expect.any(Number), order_code: order.code })
    expect(mv.note).toBeUndefined()
    expect(c.movements.find((m: Json) => m.kind === 'overpaid').correctable).toBeUndefined()
  })

  test('more than the shop still has (some of it already paid back) is refused, saying what is there', async () => {
    const { o, inv: next } = await invoiced()
    await ok(api('POST', `/orders/${o.id}/pick`, wh))
    await ok(api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Joan', cashCollected: money(next.total + 50) }))
    const extra = (await credit()).movements.find((m: Json) => m.kind === 'overpaid' && m.order_code === o.code)
    expect(extra.correctable).toBe(50)
    const have = (await credit()).available
    await ok(api('POST', `/businesses/${shop.id}/credit/refund`, finance, { amount: money(have - 10), method: 'cash' }))
    const r = await correct({ creditId: extra.id, amount: 30, note: 'typed 80 for 30' })
    expect([r.status, r.body.error.code, r.body.error.details.available]).toEqual([422, 'NOT_ENOUGH_CREDIT', 10])
  })

  test('a ledger made before corrections existed is rebuilt: rows kept, still append-only, corrections accepted', () => {
    const rows = db.prepare('SELECT * FROM shop_credits ORDER BY rowid').all()
    // Put the table back the way #60 created it (no 'correction' or 'unapplied' in its CHECKs), without the corrections.
    db.transaction(() => {
      db.exec(`DROP TRIGGER shop_credits_no_update; DROP TRIGGER shop_credits_no_delete; ALTER TABLE shop_credits RENAME TO sc_new`)
      const old = (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'sc_new'").get() as Json).sql
        .replace('CREATE TABLE "sc_new"', 'CREATE TABLE shop_credits').replace('CREATE TABLE sc_new', 'CREATE TABLE shop_credits')
        .replaceAll(",'correction'", '').replaceAll(",'unapplied'", '')
      expect(old).not.toContain("'correction'")
      db.exec(`${old}; INSERT INTO shop_credits SELECT * FROM sc_new WHERE kind != 'correction'; DROP TABLE sc_new`)
    })()
    expect(() => db.prepare("INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, on_date) SELECT 'x', workspace_id, business_id, -1, 'correction', '2026-01-01' FROM shop_credits LIMIT 1").run()).toThrow(/CHECK/)
    migrate()
    expect(db.prepare('SELECT * FROM shop_credits ORDER BY rowid').all()).toEqual((rows as Json[]).filter((r) => r.kind !== 'correction'))
    expect(() => db.prepare("UPDATE shop_credits SET amount = 1 WHERE kind = 'overpaid'").run()).toThrow(/append-only/)
    db.prepare("INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, on_date) SELECT 'x', workspace_id, business_id, -1, 'correction', '2026-01-01' FROM shop_credits LIMIT 1").run()
    expect((db.prepare("SELECT sql FROM sqlite_master WHERE name = 'shop_credits'").get() as Json).sql).toContain("'correction'")
  })
})
