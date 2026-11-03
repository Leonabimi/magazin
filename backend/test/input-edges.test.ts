// input-edges.test.ts — what the catalog, van and standing-order endpoints say
// about input they can't use: each wrong row of a catalog import named, product
// edits with a bad price or VAT rate, a van loaded or sold from with nothing (or
// with a product off sale, or cash that isn't an amount), a count that isn't a
// list of numbers, standing orders for an unknown shop or with no lines.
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

describe('input the endpoints refuse', () => {
  let owner: string, wh: string, driver: string, client: string, product: Json, andreu: Json, shop: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, wh, driver, client] = await Promise.all([login('owner@leon.es', 'owner'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.available > 20 && p.active)
    andreu = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'andreu@leon.es')
    shop = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('a catalog import names each wrong row; an empty or huge file is refused outright', async () => {
    const check = (rows: unknown[]) => api('POST', '/products/import', owner, { rows, dryRun: true })
    expect((await check([])).body.error.message).toBe('the file has no product rows')
    expect((await api('POST', '/products/import', owner, { rows: 'sku,name' })).status).toBe(400)
    expect((await check(Array.from({ length: 5001 }, (_, i) => ({ sku: `X-${i}` })))).body.error.message).toBe('import at most 5,000 products at a time')
    const r = await check([
      { name: 'No code' },
      { sku: 'NEW-1', salePrice: '3' },
      { sku: 'NEW-2', name: 'Free', salePrice: '0' },
      { sku: 'NEW-3', name: 'Odd cost', salePrice: '3', costPrice: 'abc' },
      { sku: 'NEW-4', name: 'Half crate', salePrice: '3', unitsPerCase: '2.5' },
      { sku: 'NEW-5', name: 'Low par', salePrice: '3', parLevel: '-1' },
    ])
    expect(r.body.errors).toEqual([
      { row: 2, message: 'SKU is missing' },
      { row: 3, message: 'new SKU NEW-1 needs a name' },
      { row: 4, message: 'price must be a number above 0' },
      { row: 5, message: 'cost must be a number' },
      { row: 6, message: 'units per case must be a whole number' },
      { row: 7, message: 'par level must be a whole number' },
    ])
  })

  test('a product is created inactive and with its strength; an edit with a bad price or VAT rate is refused', async () => {
    const p = (await api('POST', '/products', owner, { name: 'Raki 45%', sku: 'RAK-45', salePrice: 12, openingStock: 5, abv: 45, active: false })).body.product
    expect(p).toMatchObject({ active: false, abv: 45 })
    expect((await api('PATCH', `/products/${p.id}`, owner, { salePrice: 0 })).body.error.message).toBe('salePrice must be greater than 0')
    expect((await api('PATCH', `/products/${p.id}`, owner, { vatRate: 7 })).status).toBe(400)
    expect((await api('PATCH', `/products/${p.id}`, owner, { abv: 40 })).body.product.abv).toBe(40)
  })

  test('a van loaded with nothing, or with a product off sale; a sale with nothing or with cash that is not an amount', async () => {
    expect((await api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [] })).body.error.message).toBe('load at least one product')
    expect((await api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: 'all of it' })).status).toBe(400)
    const off = (await api('POST', '/products', owner, { name: 'Off sale', sku: 'OFF-1', salePrice: 2, openingStock: 9 })).body.product
    db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(off.id)
    const r = await api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [{ productId: off.id, qty: 1 }] })
    expect(r.status).toBe(409)
    expect(r.body.error.details.shortages).toEqual([expect.objectContaining({ product_id: off.id, reason: 'unavailable' })])
    const load = (await api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [{ productId: product.id, qty: 3 }] })).body.load
    const sale = (body: Json) => api('POST', '/van/sales', driver, { loadId: load.id, businessId: shop.id, ...body })
    expect((await sale({ lines: [] })).body.error.message).toBe('a sale needs at least one product')
    expect((await sale({ lines: [{ productId: product.id, qty: 1 }], cash: -5 })).body.error.message).toBe('cash must be an amount')
    expect((await sale({ lines: [{ productId: product.id, qty: 1 }], cash: '1e999' })).body.error.message).toBe('cash must be an amount')
    const short = await sale({ lines: [{ productId: 'not-in-the-van', qty: 1 }] })
    expect(short.body.error.details.shortages).toEqual([{ product_id: 'not-in-the-van', sku: null, requested: 1, available: 0 }])
    // Back, and a count that isn't a list of numbers counts nothing back.
    expect((await api('POST', '/van/mine/back', driver)).status).toBe(200)
    const counted = await api('POST', `/van/loads/${load.id}/check`, wh, { counts: 'all there' })
    expect(counted.status).toBe(200)
  })

  test('standing orders for an unknown shop, with no lines, or lines with nothing in them', async () => {
    expect((await api('POST', '/standing-orders', owner, { businessId: 'nope', days: [2], lines: [{ productId: product.id, qty: 1 }] })).body.error.message).toBe('unknown business')
    expect((await api('POST', '/standing-orders', client, { days: [2], lines: [{ productId: product.id, qty: 0 }, { qty: 3 }, null] })).body.error.message).toBe('a standing order needs at least one line')
    expect((await api('POST', '/standing-orders', client, { days: [2], lines: 'two crates' })).status).toBe(400)
    const so = (await api('POST', '/standing-orders', client, { days: [2], lines: [{ productId: product.id, qty: 1 }], notes: 'early' })).body.standingOrder
    const r = await api('PATCH', `/standing-orders/${so.id}`, client, { notes: null, days: [2, 2, 9, 'x'] })
    expect(r.status).toBe(200)
    expect(r.body.standingOrder).toMatchObject({ notes: '', days: [2] })
    expect((await api('PATCH', `/standing-orders/${so.id}`, client, {})).status).toBe(200)       // nothing to change
  })
  test('company details too long are refused with the field named; cleared tax ids, VAT number and IBAN are stored as none', async () => {
    const tooLong: [string, number, string][] = [['name', 121, 'the company name'], ['address', 301, 'the address'], ['phone', 41, 'the phone'], ['invoiceNote', 601, 'the invoice note'],
      ['exemptNote', 301, 'the VAT exemption note'], ['fiscalUnit', 21, 'the unit number'], ['fiscalPos', 21, 'the POS number'], ['email', 161, 'the email'], ['vatId', 25, 'the tax id']]
    for (const [field, n, label] of tooLong) {
      const r = await api('PATCH', '/workspace', owner, { [field]: 'x'.repeat(n) })
      expect(r.status, field).toBe(400)
      expect(r.body.error.message).toBe(`${label} is too long (max ${n - 1} characters)`)
    }
    const cleared = (await api('PATCH', '/workspace', owner, { vatId: '', vatNumber: '  ', iban: '' })).body.workspace
    expect(cleared).toMatchObject({ vat_id: null, vat_number: null, iban: null })
  })
})
