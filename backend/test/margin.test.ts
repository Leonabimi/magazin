// margin.test.ts — the dashboard's gross margin (GET /analytics/dashboard).
// Cost prices are entered without VAT and sale prices include it, so the
// margin compares sales without their VAT with cost: Birra Peja at €14.40
// with 18% VAT and a cost of €10.20 is 16.4%, not the 29% the VAT-inclusive
// price would suggest. Shops can't read it; other workspaces don't count.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'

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

describe('gross margin on prices without VAT', () => {
  let owner: string, shop: Json, beer: Json, bread: Json, water: Json, noCost: Json, otherOwner: string, otherBefore: Json
  const dashboard = () => ok(api('GET', '/analytics/dashboard', owner))
  const order = async (lines: [Json, number][]) =>
    (await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: lines.map(([p, qty]) => ({ productId: p.id, qty })) }))).order
  const product = async (body: Json) => (await ok(api('POST', '/products', owner, { openingStock: 100, ...body }))).product

  beforeAll(async () => {
    otherOwner = await login('owner@leon.es', 'owner')
    otherBefore = await ok(api('GET', '/analytics/dashboard', otherOwner))
    owner = (await ok(api('POST', '/auth/signup', undefined, { email: `margin-${Date.now()}@t.test`, password: 'owner-pass-1', name: 'Agron', company: `Margin ${Date.now()}` }))).token
    shop = (await ok(api('POST', '/businesses', owner, { name: 'Market Liria' }))).business
    beer = await product({ name: 'Birra Peja 0.5L × 20', sku: 'BIR-001', salePrice: 14.4, vatRate: 18, costPrice: 10.2 })
    bread = await product({ name: 'Bukë', sku: 'BUK-001', salePrice: 10, vatRate: 0, costPrice: 8 })
    water = await product({ name: 'Ujë 1L × 6', sku: 'UJE-001', salePrice: 10.8, vatRate: 8, costPrice: 9 })
    noCost = await product({ name: 'Lëng 1L × 12', sku: 'LEN-001', salePrice: 11.8, vatRate: 18 })
  })

  test('a new workspace has no margin yet, and does not see the other workspace\'s sales', async () => {
    expect(otherBefore.revenue).toBeGreaterThan(0)
    expect(await dashboard()).toMatchObject({ revenue: 0, revenue_net: 0, gross_margin: 0 })
  })

  test('Birra Peja: €14.40 with 18% VAT, cost €10.20 without → 16.4% (not 29.2%)', async () => {
    await order([[beer, 1]])
    expect(await dashboard()).toMatchObject({ revenue: 14.4, revenue_net: 12.2, gross_margin: 16.4 })
  })

  test('lines at 0% and 8% VAT come out of their own rate', async () => {
    await order([[bread, 2], [water, 3]])
    // net 12.2034 + 20 + 30 = 62.2034, cost 10.20 + 16 + 27 = 53.20 → 14.47%
    expect(await dashboard()).toMatchObject({ revenue: 66.8, revenue_net: 62.2, gross_margin: 14.5 })
  })

  test('a line keeps the rate it was sold at when the product\'s VAT changes later', async () => {
    await ok(api('PATCH', `/products/${water.id}`, owner, { vatRate: 18 }))
    expect(await dashboard()).toMatchObject({ revenue_net: 62.2, gross_margin: 14.5 })
  })

  test('a product without a cost counts at 60% of its net price', async () => {
    await order([[noCost, 1]])
    // net 62.2034 + 10 = 72.2034, cost 53.20 + 6 = 59.20 → 18.0%
    expect(await dashboard()).toMatchObject({ revenue: 78.6, revenue_net: 72.2, gross_margin: 18 })
  })

  test('cancelled orders do not count', async () => {
    const o = await order([[beer, 5]])
    await ok(api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' }))
    expect(await dashboard()).toMatchObject({ revenue: 78.6, revenue_net: 72.2, gross_margin: 18 })
  })

  test('a shop is refused; the other workspace\'s figures are unchanged', async () => {
    const client = await login('orders@barcremat.com', 'client')
    expect((await api('GET', '/analytics/dashboard', client)).status).toBe(403)
    const other = await ok(api('GET', '/analytics/dashboard', otherOwner))
    expect(other).toMatchObject({ revenue: otherBefore.revenue, revenue_net: otherBefore.revenue_net, gross_margin: otherBefore.gross_margin })
  })
})

describe('clearing a product\'s cost price', () => {
  let owner: string, shop: Json, beer: Json
  const dashboard = () => ok(api('GET', '/analytics/dashboard', owner))
  const edit = (body: Json, tok = owner) => api('PATCH', `/products/${beer.id}`, tok, body)

  beforeAll(async () => {
    owner = (await ok(api('POST', '/auth/signup', undefined, { email: `cost-${Date.now()}@t.test`, password: 'owner-pass-1', name: 'Agron', company: `Cost ${Date.now()}` }))).token
    shop = (await ok(api('POST', '/businesses', owner, { name: 'Market Liria' }))).business
    beer = (await ok(api('POST', '/products', owner, { name: 'Birra Peja 0.5L × 20', sku: 'BIR-001', salePrice: 14.4, vatRate: 18, costPrice: 10.2, openingStock: 100 }))).product
    await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: beer.id, qty: 1 }] }))
  })

  test('an edit that leaves the cost out keeps it', async () => {
    expect(await dashboard()).toMatchObject({ gross_margin: 16.4 })
    const r = await ok(edit({ name: 'Birra Peja 0.5L × 20 (new label)', salePrice: 14.4 }))
    expect(r.product.cost_price).toBe(10.2)
  })

  test('a negative or empty cost changes nothing', async () => {
    expect((await ok(edit({ costPrice: -3 }))).product.cost_price).toBe(10.2)
    expect((await ok(edit({ costPrice: '' }))).product.cost_price).toBe(10.2)
  })

  test('a cost of 0 clears it: unknown, so the margin is an estimate (60% of the net price → 40%)', async () => {
    const r = await ok(edit({ costPrice: 0 }))
    expect(r.product.cost_price).toBeNull()
    expect(await dashboard()).toMatchObject({ revenue_net: 12.2, gross_margin: 40 })
  })

  test('a new cost sets it again', async () => {
    expect((await ok(edit({ costPrice: 10.2 }))).product.cost_price).toBe(10.2)
    expect(await dashboard()).toMatchObject({ gross_margin: 16.4 })
  })

  test('a shop cannot change it (403) and nor can another workspace (404)', async () => {
    const client = await login('orders@barcremat.com', 'client')
    expect((await edit({ costPrice: 0 }, client)).status).toBe(403)
    const other = await login('owner@leon.es', 'owner')
    expect((await edit({ costPrice: 0 }, other)).status).toBe(404)
    expect((await ok(api('GET', `/products/${beer.id}`, owner))).product.cost_price).toBe(10.2)
  })
})

describe('only what was sold counts: returns at the door and invoices cancelled after delivery', () => {
  let owner: string, shop: Json, beer: Json, otherOwner: string, otherBefore: Json
  const dashboard = () => ok(api('GET', '/analytics/dashboard', owner))
  /** An order of `qty` beers taken through to delivered, with the delivery body `proof`. */
  const delivered = async (qty: number, proof: Json = {}) => {
    const o = (await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: beer.id, qty }] }))).order
    await ok(api('POST', `/orders/${o.id}/approve`, owner))
    const inv = (await ok(api('POST', `/orders/${o.id}/invoice`, owner))).invoice
    await ok(api('POST', `/orders/${o.id}/pick`, owner))
    await ok(api('POST', `/orders/${o.id}/deliver`, owner, { signedByName: 'Arta', ...proof }))
    return { o, inv }
  }
  const wire = async (id: string) => (await ok(api('GET', `/orders/${id}`, owner))).order

  beforeAll(async () => {
    otherOwner = await login('owner@leon.es', 'owner')
    otherBefore = await ok(api('GET', '/analytics/dashboard', otherOwner))
    owner = (await ok(api('POST', '/auth/signup', undefined, { email: `sold-${Date.now()}@t.test`, password: 'owner-pass-1', name: 'Agron', company: `Sold ${Date.now()}` }))).token
    shop = (await ok(api('POST', '/businesses', owner, { name: 'Market Liria' }))).business
    beer = (await ok(api('POST', '/products', owner, { name: 'Birra Peja 0.5L × 20', sku: 'BIR-001', salePrice: 14.4, vatRate: 18, costPrice: 10.2, openingStock: 100 }))).product
  })

  test('goods given back at delivery are not revenue, and the order says how many came back', async () => {
    const { o } = await delivered(5, { returns: [{ sku: 'BIR-001', qty: 2, reason: 'refused' }] })
    // 3 kept × €14.40 = €43.20, €36.61 without VAT; the margin per unit is unchanged.
    expect(await dashboard()).toMatchObject({ revenue: 43.2, revenue_net: 36.61, gross_margin: 16.4 })
    expect(await wire(o.id)).toMatchObject({ invoice_cancelled: false, lines: [expect.objectContaining({ sku: 'BIR-001', qty: 5, returned: 2 })] })
  })

  test('an order refused in full adds nothing', async () => {
    await delivered(2, { returns: [{ sku: 'BIR-001', qty: 2, reason: 'refused' }] })
    expect(await dashboard()).toMatchObject({ revenue: 43.2, revenue_net: 36.61 })
  })

  test('an invoice cancelled after delivery takes its order out of revenue', async () => {
    const { o, inv } = await delivered(1)
    expect(await dashboard()).toMatchObject({ revenue: 57.6 })
    await ok(api('POST', `/invoices/${inv.id}/void`, owner, { reason: 'wrong shop' }))
    expect(await dashboard()).toMatchObject({ revenue: 43.2, revenue_net: 36.61, gross_margin: 16.4 })
    expect(await wire(o.id)).toMatchObject({ stage: 'delivered', invoice_cancelled: true, lines: [expect.objectContaining({ returned: 0 })] })
    // The delta sync brings the change back: the void writes an order event.
    const list = (await ok(api('GET', '/orders', owner))).orders
    expect(list.find((x: Json) => x.id === o.id)).toMatchObject({ invoice_cancelled: true })
  })

  test('another workspace cannot read these orders (404) and its figures are unchanged', async () => {
    const { o } = await delivered(1)
    expect((await api('GET', `/orders/${o.id}`, otherOwner)).status).toBe(404)
    expect(await ok(api('GET', '/analytics/dashboard', otherOwner))).toMatchObject({ revenue: otherBefore.revenue, revenue_net: otherBefore.revenue_net })
  })
})
