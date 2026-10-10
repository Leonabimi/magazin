// shop-prices.test.ts — prices agreed with one shop (shop-prices.ts): the
// rule (product beats whole catalog, cheaper of promotion and shop price, end
// dates), the app's identical copy, orders and changed orders priced with
// them, the monthly report, and who may see and set what.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { linePriceFor, priceLine, shopPriceFor, type ShopPrice } from '../src/shop-prices.ts'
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

const rule = (o: Partial<ShopPrice>): ShopPrice => ({ id: 'r', productId: null, kind: 'pct', value: 3, endsOn: null, ...o })

describe('the price rule', () => {
  test('a product\'s own price beats the whole catalog; an ended one no longer counts', () => {
    const rules = [rule({ id: 'all' }), rule({ id: 'beer', productId: 'p1', kind: 'price', value: 16.2 }), rule({ id: 'old', productId: 'p2', endsOn: '2026-01-31' })]
    expect(shopPriceFor(rules, 'p1', '2026-10-10', 16.8)?.id).toBe('beer')
    expect(shopPriceFor(rules, 'p2', '2026-10-10', 10)?.id).toBe('all')
    expect(shopPriceFor(rules, 'p2', '2026-01-31', 10)?.id).toBe('old')
    expect(shopPriceFor([], 'p1', '2026-10-10', 10)).toBeNull()
  })
  test('a product price no longer below the list price does not hide the catalog discount', () => {
    // −5% on everything, and Birra fixed at 14,40 €; the list price then drops to 14,00 €.
    const rules = [rule({ id: 'all', value: 5 }), rule({ id: 'beer', productId: 'p1', kind: 'price', value: 14.4 })]
    expect(shopPriceFor(rules, 'p1', '2026-10-10', 14)?.id).toBe('all')
    expect(priceLine(14, null, shopPriceFor(rules, 'p1', '2026-10-10', 14))).toEqual({ unit: 13.3, discountPct: 5, by: 'shop' })
  })
  test('linePriceFor: the promotion for the quantity, the shop rule, and which one set the price', () => {
    const promo = { id: 'pr', name: 'x', productId: 'p1', category: null, minQty: 10, discountPct: 10, tiers: [], startsOn: null, endsOn: null, active: true }
    const rules = [rule({ id: 'all', value: 3 })]
    const at = (qty: number) => linePriceFor([promo], rules, { productId: 'p1', list: 20, qty }, { tier: 'Gold', date: '2026-10-10' })
    expect(at(1)).toMatchObject({ unit: 19.4, by: 'shop', promo: null, rule: { id: 'all' } })
    expect(at(10)).toMatchObject({ unit: 18, by: 'promo', promo: { id: 'pr' }, rule: null })
  })
  test('the cheaper of promotion and shop price wins; they never add up', () => {
    expect(priceLine(16.8, null, rule({ kind: 'price', value: 16.2 }))).toEqual({ unit: 16.2, discountPct: 3.57, by: 'shop' })
    expect(priceLine(16.8, 8, rule({ kind: 'pct', value: 3 }))).toEqual({ unit: 15.46, discountPct: 8, by: 'promo' })
    expect(priceLine(16.8, 2, rule({ kind: 'pct', value: 5 }))).toEqual({ unit: 15.96, discountPct: 5, by: 'shop' })
    expect(priceLine(10, 5, rule({ kind: 'pct', value: 5 })).by).toBe('promo')              // a tie keeps the promotion
    expect(priceLine(10, null, rule({ kind: 'price', value: 12 }))).toEqual({ unit: 10, discountPct: 0, by: null })  // never above the list price
    expect(priceLine(10, null, null)).toEqual({ unit: 10, discountPct: 0, by: null })
  })
  test('the app uses the same rule (src/prototype/shop-prices.ts)', () => {
    const body = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').split("\nimport ")[1]
    expect(body('../../src/prototype/shop-prices.ts')).toBe(body('../src/shop-prices.ts'))
  })
})

describe('shop prices in the API', () => {
  let owner: string, client: string, manager: string, finance: string, driver: string
  let beer: Json, other: Json, third: Json, biz: Json, elsewhere: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, driver] = await Promise.all([login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'),
      login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    ;[beer, other, third] = (await api('GET', '/products', owner)).body.products.filter((p: Json) => p.available > 40)
    const all = (await api('GET', '/businesses', owner)).body.businesses
    biz = all.find((b: Json) => b.name === 'Bar Cremat')
    elsewhere = all.find((b: Json) => b.id !== biz.id)
  })
  afterAll(async () => { await app?.close(); reseed() })

  const unitOf = (list: number, pct: number) => Math.round(list * (1 - pct / 100) * 100) / 100
  let fixed: Json, all3: Json
  test('the owner sets a fixed price and a whole-catalog percent; setting a product again replaces it', async () => {
    fixed = (await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: beer.id, kind: 'pct', value: 10 })).body.shopPrice
    const again = (await api('POST', '/shop-prices', manager, { businessId: biz.id, productId: beer.id, kind: 'price', value: '9.5' })).body.shopPrice
    expect(again).toMatchObject({ id: fixed.id, kind: 'price', value: 9.5, productName: beer.name, listPrice: beer.sale_price, businessName: 'Bar Cremat' })
    fixed = again
    all3 = (await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: null, kind: 'pct', value: 3 })).body.shopPrice
    expect(all3).toMatchObject({ productId: null, kind: 'pct', value: 3 })
    expect((await api('GET', `/shop-prices?businessId=${biz.id}`, owner)).body.shopPrices).toHaveLength(2)
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain('Special price set for Bar Cremat: Whole catalog −3%')
  })

  test('the shop\'s orders are priced with them and record which one; another shop pays the list price', async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: beer.id, qty: 2 }, { productId: other.id, qty: 1 }] })).body.order
    const lb = o.lines.find((l: Json) => l.sku === beer.sku), lo = o.lines.find((l: Json) => l.sku === other.sku)
    expect(lb).toMatchObject({ price: Math.min(9.5, beer.sale_price), list_price: beer.sale_price })
    expect(lo).toMatchObject({ price: unitOf(other.sale_price, 3), discount_pct: 3 })
    expect(o.total).toBeCloseTo(lb.price * 2 + lo.price, 2)
    const theirs = (await api('POST', '/orders', owner, { businessId: elsewhere.id, lines: [{ productId: other.id, qty: 1 }] })).body.order
    expect(theirs.lines[0]).toMatchObject({ price: other.sale_price, discount_pct: 0 })
  })

  test('a better promotion wins over the shop price, a worse one does not', async () => {
    const promo = (await api('POST', '/promotions', owner, { name: 'Big deal', productId: third.id, minQty: 1, discountPct: 20 })).body.promotion
    let o = (await api('POST', '/orders', client, { lines: [{ productId: third.id, qty: 1 }] })).body.order
    expect(o.lines[0]).toMatchObject({ price: unitOf(third.sale_price, 20), discount_pct: 20 })
    await api('PATCH', `/promotions/${promo.id}`, owner, { discountPct: 1 })
    o = (await api('POST', '/orders', client, { lines: [{ productId: third.id, qty: 1 }] })).body.order
    expect(o.lines[0]).toMatchObject({ price: unitOf(third.sale_price, 3), discount_pct: 3 })
    await api('PATCH', `/promotions/${promo.id}`, owner, { active: false })
  })

  test('a changed order is priced again; a price changed later leaves placed orders alone', async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: other.id, qty: 1 }] })).body.order
    await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: null, kind: 'pct', value: 10 })
    expect((await api('GET', `/orders/${o.id}`, owner)).body.order.lines[0].price).toBe(unitOf(other.sale_price, 3))
    const changed = (await api('PATCH', `/orders/${o.id}`, owner, { lines: [{ productId: other.id, qty: 2 }] })).body.order
    expect(changed.lines[0]).toMatchObject({ price: unitOf(other.sale_price, 10), discount_pct: 10 })
    await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: null, kind: 'pct', value: 3 })
  })

  test('an ended price no longer applies', async () => {
    await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: other.id, kind: 'pct', value: 50, endsOn: '2001-12-31' })
    const o = (await api('POST', '/orders', client, { lines: [{ productId: other.id, qty: 1 }] })).body.order
    expect(o.lines[0].discount_pct).toBe(3)                          // the whole-catalog price, not the ended 50%
  })

  test('the month\'s report: the discount each shop got, its prices', async () => {
    const month = new Date().toISOString().slice(0, 7)
    const r = (await api('GET', `/shop-prices/report?month=${month}`, owner)).body
    const mine = r.shops.find((s: Json) => s.businessId === biz.id)
    expect(mine).toMatchObject({ businessName: 'Bar Cremat', prices: 3 })
    expect(mine.orders).toBeGreaterThanOrEqual(3)
    expect(mine.discount).toBeGreaterThan(0)
    expect(r.total).toBe(mine.discount)
    expect((await api('GET', '/shop-prices/report?month=2001-01', owner)).body.shops.every((s: Json) => s.discount === 0)).toBe(true)
    expect((await api('GET', `/shop-prices/report?month=${month}`, finance)).status).toBe(403)
  })

  test('validation', async () => {
    const post = (b: Json) => api('POST', '/shop-prices', owner, { businessId: biz.id, ...b })
    expect((await post({ productId: beer.id, kind: 'pct', value: 95 })).status).toBe(400)
    expect((await post({ productId: beer.id, kind: 'pct', value: 0 })).status).toBe(400)
    expect((await post({ productId: null, kind: 'price', value: 5 })).status).toBe(400)   // a fixed price needs a product
    expect((await post({ productId: beer.id, kind: 'free', value: 5 })).status).toBe(400)
    expect((await post({ productId: 'nope', kind: 'pct', value: 5 })).status).toBe(400)
    expect((await post({ productId: beer.id, kind: 'pct', value: 5, endsOn: 'soon' })).status).toBe(400)
  })

  test('a shop sees only its own prices and cannot set any; staff without ord.discount cannot either', async () => {
    const mine = (await api('GET', `/shop-prices?businessId=${elsewhere.id}`, client)).body.shopPrices
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((p: Json) => p.businessId === biz.id)).toBe(true)
    for (const tok of [client, finance, driver]) {
      expect((await api('POST', '/shop-prices', tok, { businessId: biz.id, productId: beer.id, kind: 'pct', value: 50 })).status).toBe(403)
      expect((await api('DELETE', `/shop-prices/${fixed.id}`, tok)).status).toBe(403)
    }
  })

  test('changing one line leaves the others at the price they were placed at, whatever happened to the shop price since', async () => {
    const p = (await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: third.id, kind: 'pct', value: 15 })).body.shopPrice
    const o = (await api('POST', '/orders', client, { lines: [{ productId: third.id, qty: 2 }, { productId: other.id, qty: 1 }] })).body.order
    const placed = o.lines.find((l: Json) => l.sku === third.sku)
    expect(placed.discount_pct).toBe(15)
    await api('DELETE', `/shop-prices/${p.id}`, owner)                // the agreed price ends
    const changed = (await api('PATCH', `/orders/${o.id}`, client, { lines: [{ productId: third.id, qty: 2 }, { productId: other.id, qty: 3 }] })).body.order
    expect(changed.lines.find((l: Json) => l.sku === third.sku)).toMatchObject({ price: placed.price, discount_pct: 15 })
    // a price added after the order doesn't reach a line that didn't change either
    const later = (await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: other.id, kind: 'pct', value: 40 })).body.shopPrice
    const again = (await api('PATCH', `/orders/${o.id}`, client, { lines: [{ productId: third.id, qty: 3 }, { productId: other.id, qty: 3 }] })).body.order
    expect(again.lines.find((l: Json) => l.sku === other.sku).discount_pct).toBe(3)
    // the line that did change is priced again: its 15% is gone, the catalog's 3% applies
    expect(again.lines.find((l: Json) => l.sku === third.sku).discount_pct).toBe(3)
    expect(again.total).toBeCloseTo(again.lines.reduce((s: number, l: Json) => s + l.price * l.qty, 0), 2)
    await api('DELETE', `/shop-prices/${later.id}`, owner)
  })

  test('a fixed price at or above the catalog price is refused', async () => {
    for (const value of [third.sale_price, third.sale_price + 1]) {
      const r = await api('POST', '/shop-prices', owner, { businessId: biz.id, productId: third.id, kind: 'price', value })
      expect(r.status).toBe(400)
      expect(r.body.error.message).toMatch(/below the catalog price/)
    }
  })

  test('agreed prices are not for drivers, warehouse or finance; the manager who sells reads them', async () => {
    const wh = await login('sergi@leon.es', 'staff')
    for (const tok of [driver, wh, finance]) {
      expect((await api('GET', '/shop-prices', tok)).status).toBe(403)
      expect((await api('GET', `/shop-prices?businessId=${biz.id}`, tok)).status).toBe(403)
    }
    expect((await api('GET', '/shop-prices', manager)).body.shopPrices.length).toBeGreaterThan(0)
  })

  test('the report\'s month is the workspace\'s month: an order at 00:30 local on the 1st counts in that month', async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: other.id, qty: 1 }] })).body.order
    db.prepare('UPDATE orders SET placed_at = ? WHERE id = ?').run('2026-08-31 22:30:00', o.id)   // 1 Sep 00:30 in Madrid / Prishtina
    const sep = (await api('GET', '/shop-prices/report?month=2026-09', owner)).body.shops.find((s: Json) => s.businessId === biz.id)
    const aug = (await api('GET', '/shop-prices/report?month=2026-08', owner)).body.shops.find((s: Json) => s.businessId === biz.id)
    expect(sep.orders).toBe(1)
    expect(aug?.orders ?? 0).toBe(0)
  })

  test('archived shops are left out of the report', async () => {
    await api('POST', '/shop-prices', owner, { businessId: elsewhere.id, productId: null, kind: 'pct', value: 2 })
    const month = new Date().toISOString().slice(0, 7)
    const has = async () => (await api('GET', `/shop-prices/report?month=${month}`, owner)).body.shops.some((s: Json) => s.businessId === elsewhere.id)
    expect(await has()).toBe(true)
    db.prepare("UPDATE businesses SET deleted_at = datetime('now') WHERE id = ?").run(elsewhere.id)
    expect(await has()).toBe(false)
    db.prepare('UPDATE businesses SET deleted_at = NULL WHERE id = ?').run(elsewhere.id)
  })

  test('removing a price; another workspace\'s ids answer 404', async () => {
    const other = (await api('POST', '/auth/signup', undefined, { email: `sp-${Date.now()}@t.test`, password: 'secret-12', name: 'Ana', company: 'Alpha' })).body.token
    expect((await api('POST', '/shop-prices', other, { businessId: biz.id, productId: null, kind: 'pct', value: 50 })).status).toBe(404)
    expect((await api('DELETE', `/shop-prices/${fixed.id}`, other)).status).toBe(404)
    expect((await api('GET', `/shop-prices?businessId=${biz.id}`, other)).body.shopPrices).toEqual([])
    expect((await api('DELETE', `/shop-prices/${fixed.id}`, owner)).status).toBe(200)
    expect((await api('GET', `/shop-prices?businessId=${biz.id}`, owner)).body.shopPrices.some((p: Json) => p.id === fixed.id)).toBe(false)
    expect(JSON.stringify((await api('GET', '/activity', owner)).body)).toContain('Special price removed for Bar Cremat')
  })
})
