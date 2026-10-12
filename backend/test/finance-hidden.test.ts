// finance-hidden.test.ts — shop finance and purchase prices stay with fin.view (Owner,
// General Manager, Finance). Warehouse and drivers get no credit limit, balance, payment
// terms, shop credit or internal notes on a shop, and no purchase price on a product;
// the server leaves them out, whatever the app shows. A driver still gets the amount to
// collect on the order he delivers. Setting a purchase price needs fin.view too, checked
// only when the value really changes (forms send the old one back).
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
const storedProduct = (id: string) => db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Json

const SHOP_FINANCE = ['balance', 'credit_limit', 'payment_terms_days', 'credit', 'notes']
const PRICE_ONLY = 'only the Owner, General Manager or Finance can set purchase prices'

describe('finance data is for fin.view', () => {
  let owner: string, manager: string, finance: string, warehouse: string, driver: string, shop: string
  let granada: Json, beer: Json
  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
    ;[owner, manager, finance, warehouse, driver, shop] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('aleix@barcremat.com', 'client'),
    ])
    // Café Granada has an order out for delivery with Andreu; give it something worth hiding.
    granada = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Café Granada')
    expect((await api('PATCH', `/businesses/${granada.id}`, owner, { notes: 'pays late, no more credit' })).status).toBe(200)
    db.prepare('UPDATE businesses SET balance = 1234.5 WHERE id = ?').run(granada.id)
    db.prepare("UPDATE products SET supplier = 'Damm SA' WHERE sku = 'BEV-1001'").run()
    beer = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.sku === 'BEV-1001')
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('owner, General Manager and Finance read every field of a shop', async () => {
    for (const tok of [owner, manager, finance]) {
      const list = (await api('GET', '/businesses', tok)).body.businesses.find((b: Json) => b.id === granada.id)
      const one = (await api('GET', `/businesses/${granada.id}`, tok)).body.business
      for (const row of [list, one]) {
        for (const k of SHOP_FINANCE) expect(row, k).toHaveProperty(k)
        expect(row).toEqual(expect.objectContaining({ balance: 1234.5, notes: 'pays late, no more credit' }))
        expect(row.credit_limit).toBeGreaterThan(0)
      }
    }
  })

  test('warehouse and drivers get a shop without its credit limit, balance, terms, shop credit or notes', async () => {
    for (const tok of [warehouse, driver]) {
      const list = (await api('GET', '/businesses', tok)).body.businesses
      expect(list.length).toBeGreaterThan(5)
      for (const b of list) for (const k of SHOP_FINANCE) expect(b, `${b.name} ${k}`).not.toHaveProperty(k)
      const one = (await api('GET', `/businesses/${granada.id}`, tok)).body.business
      for (const k of SHOP_FINANCE) expect(one, k).not.toHaveProperty(k)
      // What it takes to find the shop and deliver is still there.
      expect(one).toEqual(expect.objectContaining({ id: granada.id, name: 'Café Granada', city: 'Granollers', phone: granada.phone, tier: granada.tier }))
      expect(one).toHaveProperty('address')
      expect(one).toHaveProperty('contact_name')
    }
  })

  test('a shop still reads its own terms and credit, but not the notes', async () => {
    const own = (await api('GET', '/businesses', shop)).body.businesses[0]
    expect(own.credit_limit).toBeGreaterThan(0)
    for (const k of ['balance', 'payment_terms_days', 'credit']) expect(own, k).toHaveProperty(k)
    expect(own).not.toHaveProperty('notes')
  })

  test('warehouse and drivers have no way round it: the shop credit, statement and invoices stay closed', async () => {
    for (const tok of [warehouse, driver]) {
      for (const url of [`/businesses/${granada.id}/credit`, `/businesses/${granada.id}/statement`, '/invoices', '/receivables/aging', '/analytics/dashboard']) {
        const r = await api('GET', url, tok)
        expect(r.status, url).toBe(403)
      }
    }
  })

  test('owner, General Manager and Finance read the purchase price; warehouse does not, but keeps the supplier', async () => {
    for (const tok of [owner, manager, finance]) {
      const p = (await api('GET', '/products', tok)).body.products.find((x: Json) => x.id === beer.id)
      expect(p.cost_price).toBeGreaterThan(0)
      expect((await api('GET', `/products/${beer.id}`, tok)).body.product.cost_price).toBe(p.cost_price)
    }
    const list = (await api('GET', '/products', warehouse)).body.products
    expect(list.length).toBeGreaterThan(10)
    for (const p of list) expect(p).not.toHaveProperty('cost_price')
    const one = (await api('GET', `/products/${beer.id}`, warehouse)).body.product
    expect(one).not.toHaveProperty('cost_price')
    expect(one).toEqual(expect.objectContaining({ sku: 'BEV-1001', supplier: 'Damm SA', sale_price: beer.sale_price, on_hand: beer.on_hand }))
    // Drivers have no catalog at all.
    expect((await api('GET', '/products', driver)).status).toBe(403)
  })

  test('receiving stock records a quantity, never a cost, and the answer has no purchase price', async () => {
    const before = storedProduct(beer.id)
    const r = await api('POST', `/products/${beer.id}/receive`, warehouse, { qty: 24, note: 'truck 7' })
    expect(r.status).toBe(200)
    expect(r.body.product).not.toHaveProperty('cost_price')
    expect(r.body.product.on_hand).toBe(before.on_hand + 24)
    expect(storedProduct(beer.id).cost_price).toBe(before.cost_price)
    // The purchase book (supplier invoices, with their costs) is Owner and Finance only.
    expect((await api('GET', '/purchases', warehouse)).status).toBe(403)
    expect((await api('POST', '/purchases', warehouse, { supplier: 'X', number: '1', total: 10 })).status).toBe(403)
  })

  test('warehouse edits a product without touching the purchase price', async () => {
    const cost = storedProduct(beer.id).cost_price
    // Changing it is refused, and nothing else in that request is saved.
    for (const costPrice of [cost + 1, 0.5]) {
      const r = await api('PATCH', `/products/${beer.id}`, warehouse, { costPrice, parLevel: 999 })
      expect(r.status, String(costPrice)).toBe(403)
      expect(r.body.error).toEqual(expect.objectContaining({ code: 'FORBIDDEN', message: PRICE_ONLY }))
    }
    expect(storedProduct(beer.id)).toEqual(expect.objectContaining({ cost_price: cost, par_level: beer.par_level }))
    // The same value sent back is not a change; the rest of the edit goes through.
    const same = await api('PATCH', `/products/${beer.id}`, warehouse, { costPrice: cost, parLevel: 210, supplier: 'Damm SA (Barcelona)' })
    expect(same.status).toBe(200)
    expect(same.body.product).not.toHaveProperty('cost_price')
    expect(same.body.product).toEqual(expect.objectContaining({ par_level: 210, supplier: 'Damm SA (Barcelona)' }))
    expect(storedProduct(beer.id).cost_price).toBe(cost)
    // No price in the body at all, like the app's form for this login: the name changes, the cost stays.
    expect((await api('PATCH', `/products/${beer.id}`, warehouse, { name: 'Estrella Damm 33cl × 24 (nou)', salePrice: beer.sale_price })).status).toBe(200)
    expect(storedProduct(beer.id)).toEqual(expect.objectContaining({ name: 'Estrella Damm 33cl × 24 (nou)', cost_price: cost }))
    // A cost of 0 clears it, so it is a change too.
    const clear = await api('PATCH', `/products/${beer.id}`, warehouse, { costPrice: 0, name: 'Wiped' })
    expect(clear.status).toBe(403)
    expect(clear.body.error.message).toBe(PRICE_ONLY)
    expect(storedProduct(beer.id)).toEqual(expect.objectContaining({ name: 'Estrella Damm 33cl × 24 (nou)', cost_price: cost }))
  })

  test('warehouse adds a product only without a purchase price', async () => {
    const refused = await api('POST', '/products', warehouse, { name: 'Birra Nova', sku: 'NEW-1', salePrice: 12, costPrice: 8 })
    expect(refused.status).toBe(403)
    expect(refused.body.error.message).toBe(PRICE_ONLY)
    expect(db.prepare("SELECT COUNT(*) c FROM products WHERE sku = 'NEW-1'").get()).toEqual({ c: 0 })
    const ok = await api('POST', '/products', warehouse, { name: 'Birra Nova', sku: 'NEW-1', salePrice: 12, openingStock: 10 })
    expect(ok.status).toBe(200)
    expect(ok.body.product).not.toHaveProperty('cost_price')
    expect(db.prepare("SELECT cost_price FROM products WHERE sku = 'NEW-1'").get()).toEqual({ cost_price: null })
  })

  test('a catalog import from warehouse may not change purchase prices either', async () => {
    const cost = storedProduct(beer.id).cost_price
    const rows = (costPrice: unknown) => ({ rows: [{ sku: 'BEV-1001', salePrice: beer.sale_price, costPrice }] })
    const refused = await api('POST', '/products/import', warehouse, rows(cost + 2))
    expect(refused.status).toBe(403)
    expect(refused.body.error.message).toBe(PRICE_ONLY)
    expect((await api('POST', '/products/import', warehouse, { rows: [{ sku: 'NEW-2', name: 'Nova 2', salePrice: 5, costPrice: 3 }] })).status).toBe(403)
    expect(storedProduct(beer.id).cost_price).toBe(cost)
    // The same cost, or none, is fine.
    expect((await api('POST', '/products/import', warehouse, rows(cost))).status).toBe(200)
    expect((await api('POST', '/products/import', warehouse, rows(''))).status).toBe(200)
    expect(storedProduct(beer.id).cost_price).toBe(cost)
  })

  test('the General Manager and the owner set purchase prices', async () => {
    const cost = storedProduct(beer.id).cost_price
    const m = await api('PATCH', `/products/${beer.id}`, manager, { costPrice: cost + 1 })
    expect(m.status).toBe(200)
    expect(m.body.product.cost_price).toBe(cost + 1)
    const o = await api('PATCH', `/products/${beer.id}`, owner, { costPrice: cost })
    expect(o.status).toBe(200)
    expect(o.body.product.cost_price).toBe(cost)
    expect((await api('POST', '/products', manager, { name: 'Birra Manager', sku: 'NEW-3', salePrice: 9, costPrice: 6 })).body.product.cost_price).toBe(6)
    expect((await api('POST', '/products/import', owner, { rows: [{ sku: 'BEV-1001', costPrice: cost + 3 }] })).status).toBe(200)
    expect(storedProduct(beer.id).cost_price).toBe(cost + 3)
    // Clearing the cost (0) is allowed for them too, and a product with no cost may be sent 0 again by anyone.
    expect((await api('PATCH', `/products/${beer.id}`, manager, { costPrice: 0 })).body.product.cost_price).toBeNull()
    expect((await api('PATCH', `/products/${beer.id}`, warehouse, { costPrice: 0, parLevel: 211 })).status).toBe(200)
    expect((await api('PATCH', `/products/${beer.id}`, owner, { costPrice: cost + 3 })).body.product.cost_price).toBe(cost + 3)
    // Finance reads costs but does not edit products at all.
    expect((await api('PATCH', `/products/${beer.id}`, finance, { costPrice: 1 })).status).toBe(403)
  })

  test('the driver still gets the amount to collect on the order he delivers', async () => {
    const mine = db.prepare(`SELECT o.id, o.code, o.total FROM orders o JOIN users u ON u.id = o.driver_user_id
      WHERE u.email = 'andreu@leon.es' AND o.stage = 'delivery'`).get() as Json
    expect(mine).toBeTruthy()
    const invoice = db.prepare("SELECT total, amount_paid, amount_credited FROM invoices WHERE order_id = ? AND status != 'void'").get(mine.id) as Json
    const due = Math.round((invoice.total - invoice.amount_paid - invoice.amount_credited) * 100) / 100
    expect(due).toBeGreaterThan(0)
    const list = (await api('GET', '/orders', driver)).body.orders.find((o: Json) => o.id === mine.id)
    expect(list).toEqual(expect.objectContaining({ code: mine.code, total: mine.total, amount_due: due, business_name: 'Café Granada', city: 'Granollers' }))
    const one = (await api('GET', `/orders/${mine.id}`, driver)).body.order
    expect(one.amount_due).toBe(due)
    // Delivering with the cash answers with the order, and the shop's balance stays out of it.
    const done = await api('POST', `/orders/${mine.id}/deliver`, driver, { signedByName: 'Berta', cashCollected: due })
    expect(done.status).toBe(200)
    expect(done.body.order.amount_due).toBe(0)
    expect(JSON.stringify(done.body)).not.toMatch(/credit_limit|balance|cost_price/)
  })

  test('the activity feed of warehouse and drivers carries no payment or credit entries', async () => {
    for (const tok of [warehouse, driver]) {
      const kinds = (await api('GET', '/activity?limit=200', tok)).body.activity.map((a: Json) => a.kind.split('.')[0])
      for (const k of kinds) expect(['order', 'standing', 'product', 'stock', 'return', 'empties']).toContain(k)
    }
  })
})
