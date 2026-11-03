// integrity.test.ts — after every money and stock flow, the stored numbers
// still agree (integrity.ts): a new workspace built only through the API
// places, changes, approves, invoices, picks and delivers orders; with exact
// cash, cash above what was due, returns checked back into stock, a paid order
// cancelled, part payment, shop credit used, paid back and corrected, stock
// received. Then stock = its movements = open orders, balances = open
// invoices, payments = invoices, no row crosses workspaces, and the fiscal
// register verifies. The checker itself is tested by breaking the data.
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
async function api(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown): Promise<Json> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  const out = res.body ? JSON.parse(res.body) : {}
  if (res.statusCode !== 200) throw new Error(`${method} ${url} → ${res.statusCode} ${res.body}`)
  return out
}
const PW = 'integrity-pass-1'
const login = async (email: string, portal: string) => (await api('POST', '/auth/login', undefined, { email, password: PW, portal })).token as string
const money = (n: number) => Math.round(n * 100) / 100

describe('the data agrees with itself after every flow', () => {
  let ws: string, owner: string, manager: string, finance: string, wh: string, driver: string, shop: string
  let driverId: string, shopRow: Json, beer: Json, water: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    const su = await api('POST', '/auth/signup', undefined, { email: `owner-${Date.now()}@integrity.test`, password: PW, name: 'Ida', company: 'Integrity Pije' })
    owner = su.token
    ws = (await api('GET', '/me', owner)).workspace.id
    beer = (await api('POST', '/products', owner, { name: 'Birra 0.5L × 20', sku: 'INT-B', salePrice: 14.4, costPrice: 10.2, vatRate: 18, openingStock: 200 })).product
    water = (await api('POST', '/products', owner, { name: 'Ujë 1.5L × 6', sku: 'INT-W', salePrice: 3.6, vatRate: 8, openingStock: 300 })).product
    shopRow = (await api('POST', '/businesses', owner, { name: 'Market Integriteti', city: 'Prishtinë', email: 'shop@integrity.test' })).business
    await api('POST', `/businesses/${shopRow.id}/contacts`, owner, { email: 'shop@integrity.test', password: PW })
    for (const [role, email] of [['manager', 'm@integrity.test'], ['finance', 'f@integrity.test'], ['warehouse', 'w@integrity.test'], ['driver', 'd@integrity.test']])
      await api('POST', '/team', owner, { name: role, email, roleKey: role, password: PW })
    ;[manager, finance, wh, driver, shop] = await Promise.all([login('m@integrity.test', 'staff'), login('f@integrity.test', 'staff'), login('w@integrity.test', 'staff'), login('d@integrity.test', 'staff'), login('shop@integrity.test', 'client')])
    driverId = (db.prepare("SELECT id FROM users WHERE email = 'd@integrity.test'").get() as Json).id
  })
  afterAll(async () => { await app?.close(); reseed() })

  const place = async (lines: [Json, number][]) => (await api('POST', '/orders', shop, { lines: lines.map(([p, qty]) => ({ productId: p.id, qty })) })).order
  const toDelivery = async (o: Json) => {
    await api('POST', `/orders/${o.id}/approve`, manager, {})
    const issued = (await api('POST', `/orders/${o.id}/invoice`, finance, {})).invoice
    const inv = (await api('GET', `/invoices/${issued.id}`, finance)).invoice
    await api('POST', `/orders/${o.id}/pick`, wh, {})
    await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: driverId })
    return inv
  }
  const clean = () => expect(checkIntegrity(ws)).toEqual([])

  test('a new workspace starts consistent', () => clean())

  test('place, change, cancel: reservations follow', async () => {
    const o = await place([[beer, 5], [water, 10]])
    await api('PATCH', `/orders/${o.id}`, shop, { lines: [{ productId: beer.id, qty: 8 }, { productId: water.id, qty: 4 }] })
    clean()
    await api('POST', `/orders/${o.id}/cancel`, manager, { reason: 'changed mind' })
    clean()
  })

  test('the full pipeline with exact cash, and with cash above what was due', async () => {
    const a = await place([[beer, 2]])
    const inv = await toDelivery(a)
    expect(inv.total).toBeGreaterThan(0)
    await api('POST', `/orders/${a.id}/deliver`, driver, { signedByName: 'Ana', cashCollected: inv.total })
    clean()
    const b = await place([[water, 6]])
    const invB = await toDelivery(b)
    await api('POST', `/orders/${b.id}/deliver`, driver, { signedByName: 'Ana', cashCollected: money(invB.total + 25) })
    clean()
  })

  test('returns at delivery, checked back into stock by the warehouse', async () => {
    const o = await place([[beer, 6], [water, 6]])
    const inv = await toDelivery(o)
    await api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Ana', cashCollected: 20, returns: [{ sku: beer.sku, qty: 2, reason: 'refused' }, { sku: water.sku, qty: 1, reason: 'damaged' }] })
    clean()
    for (const r of (await api('GET', '/returns?open=1', wh)).returns) await api('POST', `/returns/${r.id}/receive`, wh, { qty: r.qty })
    clean()
    await api('POST', `/invoices/${inv.id}/payments`, finance, { amount: 5, method: 'transfer' })
    clean()
  })

  test('a paid order cancelled, part payment, credit used, paid back and corrected', async () => {
    const paid = await place([[beer, 3]])
    await api('POST', `/orders/${paid.id}/approve`, manager, {})
    const issued = (await api('POST', `/orders/${paid.id}/invoice`, finance, {})).invoice
    const inv = (await api('GET', `/invoices/${issued.id}`, finance)).invoice
    expect(inv.total).toBeGreaterThan(0)
    await api('POST', `/invoices/${inv.id}/payments`, finance, { amount: inv.total, method: 'transfer' })
    await api('POST', `/orders/${paid.id}/cancel`, manager, { reason: 'paid by mistake' })
    clean()
    const next = await place([[beer, 4]])
    await api('POST', `/orders/${next.id}/approve`, manager, {})
    const inv2 = (await api('POST', `/orders/${next.id}/invoice`, finance, {})).invoice
    await api('POST', `/invoices/${inv2.id}/payments`, finance, { amount: 10, method: 'cash' })
    await api('POST', `/invoices/${inv2.id}/payments`, finance, { amount: 20, method: 'credit' })
    clean()
    const credit = await api('GET', `/businesses/${shopRow.id}/credit`, finance)
    const door = credit.movements.find((m: Json) => m.kind === 'overpaid')
    await api('POST', `/businesses/${shopRow.id}/credit/correct`, finance, { creditId: door.id, amount: 5, note: 'typed 25 for 20' })
    await api('POST', `/businesses/${shopRow.id}/credit/refund`, finance, { amount: 1, method: 'cash' })
    clean()
  })

  test('a van loaded, sold from (pay later, exact cash, cash above what was due), back and counted short', async () => {
    const { load } = await api('POST', '/van/loads', wh, { driverUserId: driverId, lines: [{ productId: beer.id, qty: 10 }, { productId: water.id, qty: 12 }] })
    clean()
    const shopId = shopRow.id
    await api('POST', '/van/sales', driver, { loadId: load.id, businessId: shopId, lines: [{ productId: beer.id, qty: 2 }] })
    const paid = await api('POST', '/van/sales', driver, { loadId: load.id, businessId: shopId, lines: [{ productId: water.id, qty: 6 }], cash: 0 })
    await api('POST', '/van/sales', driver, { loadId: load.id, businessId: shopId, lines: [{ productId: beer.id, qty: 1 }], cash: paid.order.total })
    await api('POST', '/van/sales', driver, { loadId: load.id, businessId: shopId, lines: [{ productId: water.id, qty: 1 }], cash: 50 })
    clean()
    await api('POST', '/van/mine/back', driver, {})
    await api('POST', `/van/loads/${load.id}/check`, wh, { counts: { [beer.id]: 6 } })   // 7 should be there: 1 missing
    clean()
  })

  test('stock received and a product edited', async () => {
    await api('POST', `/products/${water.id}/receive`, wh, { qty: 48 })
    await api('PATCH', `/products/${beer.id}`, manager, { salePrice: 15 })
    clean()
  })

  test('the checker sees broken data', () => {
    db.prepare('UPDATE products SET reserved = reserved + 1 WHERE id = ?').run(beer.id)
    db.prepare('UPDATE businesses SET balance = balance + 7 WHERE id = ?').run(shopRow.id)
    // Credit used that the shop never had.
    db.prepare("INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, on_date) VALUES ('sc-broken', ?, ?, -999, 'applied', date('now'))").run(ws, shopRow.id)
    const found = checkIntegrity(ws).map((p) => p.check)
    expect(found).toEqual(expect.arrayContaining(['stock.reserved', 'stock.ledger', 'business.balance', 'credit.negative']))
    db.prepare('UPDATE products SET reserved = reserved - 1 WHERE id = ?').run(beer.id)
    db.prepare('UPDATE businesses SET balance = balance - 7 WHERE id = ?').run(shopRow.id)
    // The ledger is append-only: balanced by an entry the other way.
    db.prepare("INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, on_date) VALUES ('sc-balance', ?, ?, 999, 'unapplied', date('now'))").run(ws, shopRow.id)
    clean()
  })

  test('the checker also sees: stock below zero, an order total that is not its lines, an overpaid invoice, a negative balance, a van that sold more than it had', () => {
    const order = db.prepare("SELECT id, total FROM orders WHERE workspace_id = ? AND stage != 'cancelled' LIMIT 1").get(ws) as { id: string; total: number }
    const paid = db.prepare("SELECT id, amount_paid FROM invoices WHERE workspace_id = ? AND status = 'paid' LIMIT 1").get(ws) as { id: string; amount_paid: number }
    const vanLine = db.prepare('SELECT l.id, l.counted FROM van_load_lines l JOIN van_loads v ON v.id = l.load_id WHERE v.workspace_id = ? LIMIT 1').get(ws) as { id: string; counted: number | null }
    const before = (db.prepare('SELECT on_hand, balance FROM products, businesses WHERE products.id = ? AND businesses.id = ?').get(water.id, shopRow.id)) as { on_hand: number; balance: number }
    db.prepare('UPDATE products SET on_hand = -1 WHERE id = ?').run(water.id)
    db.prepare('UPDATE orders SET total = total + 1 WHERE id = ?').run(order.id)
    db.prepare('UPDATE invoices SET amount_paid = amount_paid + 50 WHERE id = ?').run(paid.id)
    db.prepare('UPDATE businesses SET balance = -5 WHERE id = ?').run(shopRow.id)
    db.prepare('UPDATE van_load_lines SET counted = qty + 1 WHERE id = ?').run(vanLine.id)
    try {
      expect(checkIntegrity(ws).map((p) => p.check)).toEqual(expect.arrayContaining(['stock.negative', 'order.total', 'invoice.overpaid', 'business.balance', 'van.stock']))
    } finally {
      db.prepare('UPDATE products SET on_hand = ? WHERE id = ?').run(before.on_hand, water.id)
      db.prepare('UPDATE orders SET total = ? WHERE id = ?').run(order.total, order.id)
      db.prepare('UPDATE invoices SET amount_paid = ? WHERE id = ?').run(paid.amount_paid, paid.id)
      db.prepare('UPDATE businesses SET balance = ? WHERE id = ?').run(before.balance, shopRow.id)
      db.prepare('UPDATE van_load_lines SET counted = ? WHERE id = ?').run(vanLine.counted, vanLine.id)
    }
    clean()
  })
})
