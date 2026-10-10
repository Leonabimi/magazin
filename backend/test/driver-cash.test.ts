// driver-cash.test.ts — the cash drivers take at the door, day by day
// (cash.ts): the driver's own day, Hand over, Finance's count with the
// difference, offline deliveries on the day they happened, and a shop's
// account statement (statement.ts). Who may see and do what.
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
// The fixture workspace is in Spain (Europe/Madrid): its days, not UTC's.
const local = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(t))
const today = local(Date.now())
const yesterday = local(Date.now() - 86_400_000)

describe('driver cash and the shop statement', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string
  let product: Json, biz: Json, driverId: string
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 40)
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    driverId = (await api('GET', '/me', driver)).body.user.id
  })
  afterAll(async () => { await app?.close(); reseed() })

  /** An order delivered by the driver, with cash at the door. */
  const delivered = async (qty: number, cash: number, deliveredAt?: string) => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty }] })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    await api('POST', `/orders/${o.id}/pick`, wh)
    expect((await api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Jordi', cashCollected: cash, deliveredAt })).status).toBe(200)
    return o
  }

  let a: Json, b: Json
  test('the driver sees each cash payment of the day and the total', async () => {
    a = await delivered(2, 10)
    b = await delivered(1, 5)
    const mine = (await api('GET', '/cash/mine', driver)).body
    expect(mine.day).toBe(today)
    expect(mine.payments.map((p: Json) => [p.order_code, p.amount])).toEqual([[a.code, 10], [b.code, 5]])
    expect(mine.total).toBe(15)
    expect(mine.handover).toMatchObject({ declared: null, confirmedAt: null })
    expect((await api('GET', '/cash/mine', manager)).body.payments).toEqual([])      // only your own
  })

  test('a delivery synced later counts on the day it happened', async () => {
    const late = new Date(Date.now() - 86_400_000).toISOString()
    await delivered(1, 7, late)
    expect((await api('GET', `/cash/mine?day=${yesterday}`, driver)).body.total).toBe(7)
    expect((await api('GET', '/cash/mine', driver)).body.total).toBe(15)
  })

  test('cash taken just after local midnight counts on that local day, not the UTC day before', async () => {
    const midnight = Date.parse(`${today}T00:00:00Z`)
    const offset = Date.parse(`${local(midnight)}T${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(midnight))}:00Z`) - midnight
    const at = midnight - offset + 10 * 60_000                   // 00:10 local today = 22:10 or 23:10 UTC yesterday
    if (at > Date.now()) return                                  // the test runs in the first minutes of the day
    const o = await delivered(1, 3, new Date(at).toISOString())
    const pay = (await api('GET', '/cash/mine', driver)).body.payments.find((p: Json) => p.order_code === o.code)
    expect(pay?.amount).toBe(3)
    const inv = (await api('GET', '/invoices', owner)).body.invoices.find((i: Json) => i.order_id === o.id)
    const detail = (await api('GET', `/invoices/${inv.id}`, owner)).body
    expect(detail.payments[0].received_on).toBe(today)
    db.prepare('DELETE FROM payments WHERE order_id = ?').run(o.id)   // keep the day's totals below as they were
  })

  test('Hand over records what the phone showed; a day with no cash cannot be handed over', async () => {
    const r = await api('POST', '/cash/mine/handover', driver, { day: today })
    expect(r.body.handover).toMatchObject({ declared: 15, total: 15, confirmedAt: null })
    const none = await api('POST', '/cash/mine/handover', driver, { day: '2001-01-01' })
    expect([none.status, none.body.error.code]).toEqual([422, 'NOTHING_TO_HAND_OVER'])
    expect((await api('POST', '/cash/mine/handover', client, { day: today })).status).toBe(403)
  })

  test('Finance counts it: a shortfall is recorded with the difference, and the day is closed', async () => {
    const days = (await api('GET', `/cash/drivers?day=${today}`, finance)).body.days
    expect(days).toEqual([expect.objectContaining({ driverId, day: today, total: 15, declared: 15, counted: null })])
    expect((await api('POST', '/cash/drivers/confirm', finance, { driverId, day: today, counted: '' })).status).toBe(400)
    const r = await api('POST', '/cash/drivers/confirm', finance, { driverId, day: today, counted: 13.5, note: 'coins missing' })
    expect(r.body.day).toMatchObject({ expected: 15, counted: 13.5, difference: -1.5, note: 'coins missing', confirmedBy: expect.any(String) })
    const again = await api('POST', '/cash/drivers/confirm', finance, { driverId, day: today, counted: 15 })
    expect([again.status, again.body.error.code]).toEqual([409, 'ALREADY_CONFIRMED'])
    expect((await api('POST', '/cash/mine/handover', driver, { day: today })).status).toBe(409)
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toMatch(/Cash from .+ counted: €13\.50 of €15\.00 — €1\.50 short/)
  })

  test('cash taken after the count shows as late; a day without a handover can still be counted', async () => {
    await delivered(1, 4)
    const d = (await api('GET', `/cash/drivers?day=${today}`, owner)).body.days[0]
    expect(d).toMatchObject({ total: 19, expected: 15, late: 4 })
    const y = await api('POST', '/cash/drivers/confirm', owner, { driverId, day: yesterday, counted: 7 })
    expect(y.body.day).toMatchObject({ declared: null, expected: 7, difference: 0 })
    const month = (await api('GET', `/cash/drivers?month=${today.slice(0, 7)}`, finance)).body.days
    expect(month.length).toBeGreaterThanOrEqual(1)
  })

  test('who may count and see: Finance and the owner, not the driver, warehouse or shop', async () => {
    for (const tok of [driver, wh, client]) expect((await api('POST', '/cash/drivers/confirm', tok, { driverId, day: '2001-01-02', counted: 1 })).status).toBe(403)
    for (const tok of [driver, wh, client]) expect((await api('GET', '/cash/drivers', tok)).status).toBe(403)
    expect((await api('GET', '/cash/drivers', manager)).status).toBe(200)                    // fin.view: can look
    expect((await api('POST', '/cash/drivers/confirm', manager, { driverId, day: '2001-01-02', counted: 1 })).status).toBe(403)
    expect((await api('POST', '/cash/drivers/confirm', finance, { driverId: 'nobody', day: today, counted: 1 })).status).toBe(404)
    const none = await api('POST', '/cash/drivers/confirm', finance, { driverId, day: '2001-01-02', counted: 1 })
    expect(none.body.error.code).toBe('NOTHING_TO_COUNT')
  })

  test('the statement: opening balance, invoices, credit notes and payments with the running balance, and what is still unpaid', async () => {
    const unpaid = await delivered(3, 0)
    const s = (await api('GET', `/businesses/${biz.id}/statement?from=${today}&to=${today}`, finance)).body.statement
    expect(s.business).toMatchObject({ id: biz.id, name: 'Bar Cremat' })
    const kinds = s.lines.map((l: Json) => l.kind)
    expect(kinds).toContain('invoice'); expect(kinds).toContain('payment')
    let bal = s.opening
    for (const l of s.lines) { bal = money(bal + l.debit - l.credit); expect(l.balance).toBe(bal) }
    expect(s.closing).toBe(bal)
    expect(s.totals.debit - s.totals.credit).toBeCloseTo(s.closing - s.opening, 2)
    expect(s.lines.filter((l: Json) => l.kind === 'payment').every((l: Json) => l.method === 'cash' && l.ref)).toBe(true)
    // the unpaid invoice is not yet due
    expect(s.aging.notDue).toBeGreaterThanOrEqual(unpaid.total)
    // a cancelled invoice and its credit note net to zero
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }] })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    const inv = (await api('POST', `/orders/${o.id}/invoice`, finance)).body.invoice
    await api('POST', `/invoices/${inv.id}/void`, finance, { reason: 'wrong shop' })
    const s2 = (await api('GET', `/businesses/${biz.id}/statement?from=${today}&to=${today}`, owner)).body.statement
    expect(s2.closing).toBe(s.closing)
    expect(s2.lines.find((l: Json) => l.kind === 'credit_note' && l.ref === inv.code)).toBeTruthy()
    // a period after everything starts from the closing balance
    const later = (await api('GET', `/businesses/${biz.id}/statement?from=2099-01-01&to=2099-12-31`, owner)).body.statement
    expect(later).toMatchObject({ opening: s2.closing, closing: s2.closing, lines: [] })
  })

  test('a shop reads its own statement only; drivers cannot; another workspace gets 404', async () => {
    expect((await api('GET', `/businesses/${biz.id}/statement`, client)).body.statement.business.id).toBe(biz.id)
    const others = (await api('GET', '/businesses', owner)).body.businesses.filter((x: Json) => x.id !== biz.id)
    expect((await api('GET', `/businesses/${others[0].id}/statement`, client)).status).toBe(404)
    expect((await api('GET', `/businesses/${biz.id}/statement`, driver)).status).toBe(403)
    expect((await api('GET', `/businesses/${biz.id}/statement?from=2026-12-01&to=2026-01-01`, owner)).status).toBe(400)
    const other = (await api('POST', '/auth/signup', undefined, { email: `st-${Date.now()}@t.test`, password: 'secret-12', name: 'Ana', company: 'Alpha' })).body.token
    expect((await api('GET', `/businesses/${biz.id}/statement`, other)).status).toBe(404)
    expect((await api('GET', '/cash/drivers', other)).body.days).toEqual([])
  })
})
