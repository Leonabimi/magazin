// staff-scope.test.ts — what staff without fin.view (Warehouse, Drivers) may read
// and write about money (auth.ts → seesMoney): no purchase prices, no shop's
// credit limit, balance, payment terms, shop credit or the supplier's notes on
// it — in any reply, from any readable endpoint; and no setting a purchase price
// (create, edit, import), not even an unchanged one, so it can't be guessed.
// The Owner, General Manager and Finance keep seeing all of it.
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

/** Every key anywhere in a reply. */
const keysOf = (o: Json, out = new Set<string>()): Set<string> => {
  if (Array.isArray(o)) o.forEach((x) => keysOf(x, out))
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { out.add(k); keysOf(v, out) }
  return out
}
const MONEY_KEYS = ['cost_price', 'costPrice', 'credit_limit', 'creditLimit', 'payment_terms_days', 'paymentTermsDays']
const SHOP_MONEY = ['credit_limit', 'balance', 'payment_terms_days', 'credit', 'notes']

describe('what staff without fin.view see and set about money', () => {
  let owner: string, manager: string, finance: string, wh: string, driver: string, client: string
  let biz: Json, product: Json, order: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, manager, finance, wh, driver, client] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    // Give the shop something to hide: notes, a limit and terms.
    db.prepare("UPDATE businesses SET notes = 'pays late, no more credit', credit_limit = 900, payment_terms_days = 14 WHERE id = ?").run(biz.id)
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 5)
    db.prepare('UPDATE products SET cost_price = 7.25 WHERE id = ?').run(product.id)
    order = (await api('GET', '/orders', owner)).body.orders[0]
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('shops: Warehouse and Drivers get the details, not the money or our notes; Owner, Manager and Finance get all', async () => {
    for (const tok of [wh, driver]) {
      const list = (await api('GET', '/businesses', tok)).body.businesses
      const one = (await api('GET', `/businesses/${biz.id}`, tok)).body.business
      for (const row of [list.find((b: Json) => b.id === biz.id), one]) {
        expect(row).toMatchObject({ id: biz.id, name: 'Bar Cremat', phone: expect.any(String) })
        expect(row).toHaveProperty('address')
        for (const k of SHOP_MONEY) expect(row, k).not.toHaveProperty(k)
      }
      expect(list.every((b: Json) => SHOP_MONEY.every((k) => !(k in b)))).toBe(true)
    }
    for (const tok of [owner, manager, finance]) {
      expect((await api('GET', `/businesses/${biz.id}`, tok)).body.business).toMatchObject({ notes: 'pays late, no more credit', credit_limit: 900, payment_terms_days: 14, balance: expect.any(Number), credit: expect.any(Number) })
    }
    expect((await api('GET', `/businesses/${biz.id}`, client)).body.business).not.toHaveProperty('notes')   // unchanged for the shop itself
  })

  test('products: Warehouse gets no purchase price, in any reply; Manager and Finance do', async () => {
    const rows = (await api('GET', '/products', wh)).body.products
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.some((p: Json) => 'cost_price' in p)).toBe(false)
    expect(rows.find((p: Json) => p.id === product.id)).toHaveProperty('supplier')   // staff still see who we buy from
    expect((await api('GET', `/products/${product.id}`, wh)).body.product).not.toHaveProperty('cost_price')
    const received = await api('POST', `/products/${product.id}/receive`, wh, { qty: 1 })
    expect([received.status, 'cost_price' in received.body.product]).toEqual([200, false])
    const edited = await api('PATCH', `/products/${product.id}`, wh, { parLevel: 7 })
    expect([edited.status, 'cost_price' in edited.body.product, edited.body.product.par_level]).toEqual([200, false, 7])
    for (const tok of [manager, finance, owner]) expect((await api('GET', `/products/${product.id}`, tok)).body.product.cost_price).toBe(7.25)
    expect((await api('GET', '/products', driver)).status).toBe(403)   // Drivers don't read the catalog at all
  })

  test('Warehouse can\'t set a purchase price: create, edit (even unchanged, so it can\'t be guessed), import', async () => {
    const refused = (r: { status: number; body: Json }) => expect([r.status, r.body.error?.details?.required_perm]).toEqual([403, ['fin.view']])
    refused(await api('POST', '/products', wh, { name: 'Lëng Molle 1L', salePrice: 2.4, costPrice: 1.1 }))
    for (const costPrice of [7.25, 8, 0, '7.25']) refused(await api('PATCH', `/products/${product.id}`, wh, { costPrice }))
    refused(await api('POST', '/products/import', wh, { rows: [{ sku: product.sku, costPrice: '7.25' }], dryRun: true }))
    refused(await api('POST', '/products/import', wh, { rows: [{ sku: 'NEW-1', name: 'New', salePrice: '2', costPrice: '1' }] }))
    expect(db.prepare('SELECT cost_price FROM products WHERE id = ?').get(product.id)).toEqual({ cost_price: 7.25 })
    // Without a cost, all of it still works for the warehouse.
    const made = await api('POST', '/products', wh, { name: 'Lëng Molle 1L', salePrice: 2.4 })
    expect([made.status, 'cost_price' in made.body.product]).toEqual([200, false])
    expect(db.prepare('SELECT cost_price FROM products WHERE id = ?').get(made.body.product.id)).toEqual({ cost_price: null })
    expect((await api('POST', '/products/import', wh, { rows: [{ sku: product.sku, parLevel: '9' }] })).body).toMatchObject({ applied: true, updated: 1 })
    // Those who see it still set it.
    expect((await api('PATCH', `/products/${product.id}`, manager, { costPrice: 7.5 })).body.product.cost_price).toBe(7.5)
    expect((await api('PATCH', `/products/${product.id}`, owner, { costPrice: 7.25 })).body.product.cost_price).toBe(7.25)
  })

  test('nothing readable by Warehouse or Drivers carries a purchase price or a shop\'s credit terms', async () => {
    const urls = ['/me', '/businesses', `/businesses/${biz.id}`, '/products', `/products/${product.id}`, '/orders', `/orders/${order.apiId ?? order.id}`,
      '/deliveries', '/activity', '/returns', '/standing-orders', '/empties', `/empties/history?businessId=${biz.id}`, '/team', '/workspace',
      '/promotions', '/roles', '/pulse', '/cash/mine', '/invoices', '/credit-notes', `/businesses/${biz.id}/statement`, `/businesses/${biz.id}/credit`,
      '/shop-prices', '/fiscal/receipts', '/analytics/dashboard', '/receivables/aging', '/cash/drivers']
    let read = 0
    for (const tok of [wh, driver]) for (const url of urls) {
      const r = await api('GET', url, tok)
      if (r.status !== 200) { expect([403, 404], url).toContain(r.status); continue }
      read++
      const found = MONEY_KEYS.filter((k) => keysOf(r.body).has(k))
      expect(found, `${url} leaks ${found.join(', ')}`).toEqual([])
    }
    expect(read).toBeGreaterThan(20)
  })
})
