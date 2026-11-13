// money.test.ts — where orders, invoices and money meet: cancelling a paid order
// leaves what was paid as the shop's credit, voiding an invoice settles its order, a consumer's
// fiscal receipt covers only what they kept, the KPIs are computed rather than
// made up, and an owner who has used the app for real can still delete it.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { runScheduledDeletions } from '../src/workspace-data.ts'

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

beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
afterAll(async () => { await app?.close(); reseed() })

describe('cancelling and voiding when money is involved', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string, prod: Json
  beforeAll(async () => {
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    prod = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 50)
  })
  /** A client order taken through approval and invoicing (stage "picking"). */
  const invoiced = async (qty = 3) => {
    const o = (await ok(api('POST', '/orders', client, { lines: [{ productId: prod.id, qty }] }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, manager))
    const inv = (await ok(api('POST', `/orders/${o.id}/invoice`, finance))).invoice
    return { o, inv: (await ok(api('GET', `/invoices/${inv.id}`, owner))).invoice }
  }
  const stage = async (id: string) => (await ok(api('GET', `/orders/${id}`, owner))).order.stage
  const reserved = async () => (await ok(api('GET', `/products/${prod.id}`, owner))).product.reserved

  test('an order paid in full can be cancelled: what was paid becomes the shop\'s credit (shop-credit.test.ts)', async () => {
    const { o, inv } = await invoiced()
    await ok(api('POST', `/invoices/${inv.id}/payments`, finance, { amount: inv.total, method: 'transfer' }))
    const r = await ok(api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'changed mind' }))
    expect(r.credited).toBe(inv.total)
    expect(await stage(o.id)).toBe('cancelled')
    const after = (await ok(api('GET', `/invoices/${inv.id}`, owner))).invoice
    expect(after.status).toBe('void')
    expect(after.credit_note.reason).toBe(`order ${o.code} cancelled: changed mind`)
    expect((await ok(api('GET', `/businesses/${inv.business_id}/credit`, finance))).available).toBeGreaterThanOrEqual(inv.total)
  })

  test('an unpaid invoiced order still cancels: credit note, stock released', async () => {
    const before = await reserved()
    const { o, inv } = await invoiced(4)
    expect(await reserved()).toBe(before + 4)
    await ok(api('POST', `/orders/${o.id}/cancel`, owner, { reason: '  shop closed  ' }))
    expect(await stage(o.id)).toBe('cancelled')
    expect(await reserved()).toBe(before)
    const after = (await ok(api('GET', `/invoices/${inv.id}`, owner))).invoice
    expect(after.status).toBe('void')
    expect(after.credit_note.reason).toBe(`order ${o.code} cancelled: shop closed`)
  })

  test('voiding the invoice of an order still in the warehouse cancels that order', async () => {
    const before = await reserved()
    const { o, inv } = await invoiced(2)
    const r = await ok(api('POST', `/invoices/${inv.id}/void`, finance, { reason: 'wrong prices' }))
    expect(r.orderCancelled).toBe(true)
    expect(await stage(o.id)).toBe('cancelled')
    expect(await reserved()).toBe(before)
  })

  test("an invoice can't be voided while its order is out for delivery; after delivery it can", async () => {
    const { o, inv } = await invoiced(1)
    await ok(api('POST', `/orders/${o.id}/pick`, wh))
    const r = await api('POST', `/invoices/${inv.id}/void`, finance, { reason: 'x' })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('ORDER_OUT_FOR_DELIVERY')
    await ok(api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Aleix' }))
    const v = await ok(api('POST', `/invoices/${inv.id}/void`, finance, { reason: 'goods sent back the next day' }))
    expect(v.orderCancelled).toBe(false)
    expect(await stage(o.id)).toBe('delivered')
  })
})

describe('a Kosovo workspace used for real', () => {
  let owner: string, wsId: string, company: string, beer: Json, crate: Json, shop: Json, person: Json
  beforeAll(async () => {
    company = `Real Use ${Date.now()}`
    const su = await ok(api('POST', '/auth/signup', undefined, { email: `real-${Date.now()}@t.test`, password: 'owner-pass-1', name: 'Rina', company }))
    owner = su.token
    wsId = su.workspace.id
    await ok(api('PATCH', '/workspace', owner, { fiscalMode: 'test', vatId: '811234567' }))
    beer = (await ok(api('POST', '/products', owner, { name: 'Beer 0.5L × 20', sku: 'B-1', salePrice: 14.4, vatRate: 18, costPrice: 10.2, openingStock: 100 }))).product
    crate = (await ok(api('POST', '/products', owner, { name: 'Water crate', sku: 'W-1', salePrice: 3.6, vatRate: 18, openingStock: 100, returnable: true, deposit: 2 }))).product
    shop = (await ok(api('POST', '/businesses', owner, { name: 'Market One' }))).business
    person = (await ok(api('POST', '/businesses', owner, { name: 'Ana Individual', kind: 'consumer' }))).business
  })
  const deliver = async (biz: Json, lines: Json[], proof: Json = {}) => {
    const o = (await ok(api('POST', '/orders', owner, { businessId: biz.id, lines }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, owner))
    await ok(api('POST', `/orders/${o.id}/invoice`, owner))
    await ok(api('POST', `/orders/${o.id}/pick`, owner))
    await ok(api('POST', `/orders/${o.id}/deliver`, owner, { signedByName: 'X', ...proof }))
    return o
  }
  const receiptsOf = async (orderId: string) => (await ok(api('GET', `/fiscal/receipts?orderId=${orderId}`, owner))).receipts

  test("no made-up KPIs: DSO and on-time delivery are computed, or empty when there's nothing to compute", async () => {
    const dash = await ok(api('GET', '/analytics/dashboard', owner))
    expect(dash).not.toHaveProperty('fill_rate')
    expect(dash.dso).toBeNull()
    expect(dash.on_time_delivery).toBeNull()
    expect((await ok(api('GET', '/receivables/aging', owner))).dso).toBeNull()
  })

  test("a consumer's fiscal receipt covers only what they kept", async () => {
    const o = await deliver(person, [{ productId: beer.id, qty: 4 }], { returns: [{ sku: 'B-1', qty: 2, reason: 'refused' }], cashCollected: 28.8 })
    const [r] = await receiptsOf(o.id)
    expect(r.total).toBe(28.8)
    expect(r.receipt.items.map((i: Json) => [i.sku, i.qty])).toEqual([['B-1', 2]])
    expect(r.receipt.payments).toEqual([{ method: 'cash', amount: 28.8 }])
    // Everything given back: nothing was sold, so no receipt.
    const all = await deliver(person, [{ productId: beer.id, qty: 1 }], { returns: [{ sku: 'B-1', qty: 1, reason: 'refused' }] })
    expect(await receiptsOf(all.id)).toEqual([])
  })

  test('after real use the KPIs have numbers behind them', async () => {
    await deliver(shop, [{ productId: crate.id, qty: 5 }], { emptiesReturned: { [crate.id]: 2 } })
    const dash = await ok(api('GET', '/analytics/dashboard', owner))
    expect(dash.on_time_delivery).toBeGreaterThanOrEqual(0)
    expect(dash.on_time_delivery).toBeLessThanOrEqual(100)
    expect(typeof dash.dso).toBe('number')
  })

  test('receivables by age: each unpaid invoice in its bucket by days past due', async () => {
    const before = (await ok(api('GET', '/receivables/aging', owner))).buckets
    const ages = [45, 75, 120]
    const invs: Json[] = []
    for (let i = 0; i < ages.length; i++) {
      const o = await deliver(shop, [{ productId: beer.id, qty: 1 }])
      invs.push(db.prepare('SELECT id, total, due_date FROM invoices WHERE order_id = ?').get(o.id))
    }
    const set = db.prepare('UPDATE invoices SET due_date = ? WHERE id = ?')
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
    try {
      ages.forEach((n, i) => set.run(daysAgo(n), invs[i].id))
      const { buckets, outstanding } = await ok(api('GET', '/receivables/aging', owner))
      const each = invs[0].total
      expect(buckets['31-60']).toBeCloseTo(before['31-60'] + each, 2)
      expect(buckets['61-90']).toBeCloseTo(before['61-90'] + each, 2)
      expect(buckets['90+']).toBeCloseTo(before['90+'] + each, 2)
      expect(buckets['0-30']).toBeCloseTo(before['0-30'], 2)
      expect(outstanding).toBeCloseTo(Object.values(buckets as Record<string, number>).reduce((a, b) => a + b, 0), 2)
      // The shop's own statement ages the same invoices the same way.
      const st = await ok(api('GET', `/businesses/${shop.id}/statement?from=2026-01-01&to=${daysAgo(0)}`, owner))
      expect(st.statement?.aging ?? st.aging).toMatchObject({ d31_60: expect.any(Number), d61_90: expect.any(Number), d90: expect.any(Number) })
      const aging = st.statement?.aging ?? st.aging
      for (const k of ['d31_60', 'd61_90', 'd90']) expect(aging[k]).toBeGreaterThanOrEqual(each - 0.01)
    } finally {
      invs.forEach((i) => set.run(i.due_date, i.id))     // issued invoices are not changed for real
    }
  })

  test('the owner can still delete everything: invoices, credit notes, receipts, returns, empties and the rest', async () => {
    // A paid, then cancelled invoiced order (credit note, shop credit), a promotion, a standing order and a purchase invoice.
    const o = (await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: beer.id, qty: 1 }] }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, owner))
    const inv = (await ok(api('POST', `/orders/${o.id}/invoice`, owner))).invoice
    await ok(api('POST', `/invoices/${inv.id}/payments`, owner, { amount: 1, method: 'cash' }))
    await ok(api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' }))
    await ok(api('POST', '/promotions', owner, { name: '10+', productId: beer.id, minQty: 10, discountPct: 5 }))
    await ok(api('POST', '/standing-orders', owner, { businessId: shop.id, days: [1], lines: [{ productId: beer.id, qty: 2 }] }))
    await ok(api('POST', '/purchases', owner, { supplier: 'Birra Peja', number: 'F-1', date: '2026-10-01', rates: { 18: { net: 100 } } }))
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
      .filter((t) => (db.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).some((c) => c.name === 'workspace_id'))
    const left = () => Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) c FROM "${t}" WHERE workspace_id = ?`).get(wsId) as { c: number }).c]).filter(([, c]) => c))
    for (const t of ['invoices', 'credit_notes', 'fiscal_journal', 'fiscal_receipts', 'order_returns', 'empties_movements', 'shop_credits']) expect(left()[t], t).toBeGreaterThan(0)

    const r = await api('POST', '/auth/delete-account', owner, { password: 'owner-pass-1', confirm: company })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    // Nothing goes for 30 days (workspace-data.ts); then all of it does.
    expect(left().invoices).toBeGreaterThan(0)
    expect(runScheduledDeletions(new Date(Date.now() + 31 * 86_400_000))).toContain(wsId)
    expect(left()).toEqual({})
    expect((db.prepare('SELECT COUNT(*) c FROM order_lines WHERE order_id NOT IN (SELECT id FROM orders)').get() as { c: number }).c).toBe(0)
    // Other workspaces keep their register intact.
    const leon = (db.prepare("SELECT id FROM workspaces WHERE name = 'Leon Distribució SL'").get() as { id: string }).id
    expect((await ok(api('GET', '/fiscal/journal', await login('owner@leon.es', 'owner')))).journal.ok).toBe(true)
    expect(leon).toBeTruthy()
  })
})
