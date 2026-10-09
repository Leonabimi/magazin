// promotions.test.ts — volume discounts: the pricing rules themselves, and how
// orders, order changes and the promotions API use them.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { bestPromo, discounted, nextPromo, type Promo } from '../src/promotions.ts'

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

const P = (o: Partial<Promo>): Promo => ({ id: 'x', name: 'x', productId: null, category: null, minQty: 1, discountPct: 5, tiers: [], startsOn: null, endsOn: null, active: true, ...o })

describe('pricing rules', () => {
  const ctx = { tier: 'Gold', date: '2026-10-09' }
  const promos = [
    P({ id: 'peja10', productId: 'peja', minQty: 10, discountPct: 8 }),
    P({ id: 'peja20', productId: 'peja', minQty: 20, discountPct: 12 }),
    P({ id: 'beer5', category: 'Beer', minQty: 5, discountPct: 5 }),
    P({ id: 'gold', minQty: 1, discountPct: 3, tiers: ['Gold', 'Platinum'] }),
    P({ id: 'old', productId: 'peja', minQty: 1, discountPct: 50, endsOn: '2026-01-01' }),
    P({ id: 'off', productId: 'peja', minQty: 1, discountPct: 60, active: false }),
  ]
  test('the biggest discount the line qualifies for wins; they do not stack', () => {
    expect(bestPromo(promos, { productId: 'peja', category: 'Beer', qty: 4 }, ctx)?.id).toBe('gold')
    expect(bestPromo(promos, { productId: 'peja', category: 'Beer', qty: 5 }, ctx)?.id).toBe('beer5')
    expect(bestPromo(promos, { productId: 'peja', category: 'Beer', qty: 10 }, ctx)?.id).toBe('peja10')
    expect(bestPromo(promos, { productId: 'peja', category: 'Beer', qty: 25 }, ctx)?.id).toBe('peja20')
  })
  test('tiers, dates and paused promotions', () => {
    expect(bestPromo(promos, { productId: 'water', category: 'Water', qty: 1 }, { tier: 'Silver', date: '2026-10-09' })).toBeNull()
    expect(bestPromo(promos, { productId: 'peja', qty: 1 }, { tier: null, date: '2025-12-31' })?.id).toBe('old')
  })
  test('nextPromo says how many more for a better price', () => {
    expect(nextPromo(promos, { productId: 'peja', category: 'Beer', qty: 7 }, ctx)).toEqual({ promo: expect.objectContaining({ id: 'peja10' }), more: 3 })
    expect(nextPromo(promos, { productId: 'peja', category: 'Beer', qty: 25 }, ctx)).toBeNull()
  })
  test('discounted rounds to the cent', () => {
    expect(discounted(14.4, 8)).toBe(13.25)
    expect(discounted(9.99, 33.33)).toBe(6.66)
  })
  test('the app uses the same rules (src/prototype/promotions.ts)', () => {
    const body = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8').split('\nexport interface Promo')[1]
    expect(body('../../src/prototype/promotions.ts')).toBe(body('../src/promotions.ts'))
  })
})

describe('promotions in the API', () => {
  let owner: string, client: string, driver: string, beer: Json, other: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, driver] = await Promise.all([login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('andreu@leon.es', 'staff')])
    const ps = (await api('GET', '/products', owner)).body.products.filter((p: Json) => p.available > 40)
    beer = ps[0]
    other = ps.find((p: Json) => p.category !== beer.category)
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('an order line at or above the minimum is priced with the discount; below it, at list price', async () => {
    const promo = (await api('POST', '/promotions', owner, { name: 'Volume', productId: beer.id, minQty: 10, discountPct: 10 })).body.promotion
    expect(promo).toMatchObject({ productId: beer.id, minQty: 10, discountPct: 10, tiers: [], active: true })

    const small = (await api('POST', '/orders', client, { lines: [{ productId: beer.id, qty: 9 }] })).body.order
    expect(small.lines[0]).toMatchObject({ price: beer.sale_price, list_price: beer.sale_price, discount_pct: 0 })
    const big = (await api('POST', '/orders', client, { lines: [{ productId: beer.id, qty: 10 }] })).body.order
    const unit = Math.round(beer.sale_price * 0.9 * 100) / 100
    expect(big.lines[0]).toMatchObject({ price: unit, list_price: beer.sale_price, discount_pct: 10 })
    expect(big.total).toBeCloseTo(unit * 10, 2)
    // and the invoice follows the order total
    const manager = await login('marta@leon.es', 'staff'), finance = await login('nuria@leon.es', 'staff')
    await api('POST', `/orders/${big.id}/approve`, manager)
    const inv = (await api('POST', `/orders/${big.id}/invoice`, finance)).body.invoice
    expect((await api('GET', `/invoices/${inv.id}`, owner)).body.invoice.total).toBeCloseTo(big.total, 2)

    // changing the quantity re-prices from the list price: down to 9 loses the discount
    const edited = (await api('PATCH', `/orders/${small.id}`, owner, { lines: [{ productId: beer.id, qty: 12 }] })).body.order
    expect(edited.lines[0]).toMatchObject({ discount_pct: 10, price: unit })
    await api('PATCH', `/promotions/${promo.id}`, owner, { active: false })
  })

  test('tier and date limits; a shop only sees the promotions that apply to it', async () => {
    await api('POST', '/promotions', owner, { name: 'Platinum only', category: other.category, minQty: 1, discountPct: 20, tiers: ['Platinum'] })
    await api('POST', '/promotions', owner, { name: 'Expired', productId: other.id, minQty: 1, discountPct: 30, startsOn: '2001-01-01', endsOn: '2001-12-31' })
    await api('POST', '/promotions', owner, { name: 'Gold welcome', minQty: 1, discountPct: 2, tiers: ['Gold'] }) // Bar Cremat is Gold
    const seen = (await api('GET', '/promotions', client)).body.promotions.map((p: Json) => p.name)
    expect(seen).toEqual(['Gold welcome'])
    expect((await api('GET', '/promotions', owner)).body.promotions.length).toBeGreaterThanOrEqual(4)
    const o = (await api('POST', '/orders', client, { lines: [{ productId: other.id, qty: 1 }] })).body.order
    expect(o.lines[0].discount_pct).toBe(2)
  })

  test('validation and permissions', async () => {
    expect((await api('POST', '/promotions', owner, { name: '', minQty: 1, discountPct: 5 })).status).toBe(400)
    expect((await api('POST', '/promotions', owner, { name: 'x', minQty: 1, discountPct: 95 })).status).toBe(400)
    expect((await api('POST', '/promotions', owner, { name: 'x', minQty: 0, discountPct: 5 })).status).toBe(400)
    expect((await api('POST', '/promotions', owner, { name: 'x', minQty: 1, discountPct: 5, tiers: ['Diamond'] })).status).toBe(400)
    expect((await api('POST', '/promotions', owner, { name: 'x', minQty: 1, discountPct: 5, startsOn: '2026-10-10', endsOn: '2026-10-01' })).status).toBe(400)
    expect((await api('POST', '/promotions', owner, { name: 'x', minQty: 1, discountPct: 5, productId: 'nope' })).status).toBe(400)
    expect((await api('POST', '/promotions', client, { name: 'x', minQty: 1, discountPct: 5 })).status).toBe(403)
    expect((await api('POST', '/promotions', driver, { name: 'x', minQty: 1, discountPct: 5 })).status).toBe(403)
    const p = (await api('POST', '/promotions', owner, { name: 'Temp', minQty: 1, discountPct: 1 })).body.promotion
    expect((await api('DELETE', `/promotions/${p.id}`, client)).status).toBe(403)
    expect((await api('DELETE', `/promotions/${p.id}`, owner)).status).toBe(200)
    expect((await api('PATCH', `/promotions/${p.id}`, owner, { active: false })).status).toBe(404)
  })
})
