// purchases.test.ts — the purchase book (purchase-book.ts) and the month's VAT:
// supplier invoices checked and stored, duplicates refused, removal, VAT to
// pay = sales VAT − purchase VAT, only fin.vat.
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

describe('purchase book and VAT', () => {
  let owner: string, finance: string, manager: string, client: string
  const month = new Date().toISOString().slice(0, 7)
  const today = new Date().toISOString().slice(0, 10)
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, finance, manager, client] = await Promise.all([login('owner@leon.es', 'owner'), login('nuria@leon.es', 'staff'), login('marta@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
  })
  afterAll(async () => { await app?.close(); reseed() })
  const add = (body: Json, tok = finance) => api('POST', '/purchases', tok, body)
  const base = { supplier: 'Birra Peja SH.A.', supplierNui: '810000999', number: 'F-1001', date: today }

  test('a supplier invoice is stored with VAT per rate; VAT left out is calculated', async () => {
    const r = await add({ ...base, rates: { 21: { net: 1000 }, 10: { net: 50, vat: 5 } } })
    expect(r.status).toBe(200)
    expect(r.body.purchase).toMatchObject({ supplier: 'Birra Peja SH.A.', net: 1050, vat: 215, total: 1265, rates: { 21: { net: 1000, vat: 210 }, 10: { net: 50, vat: 5 } } })
  })

  test('checks: rate of the country, VAT that matches, required fields, no duplicates', async () => {
    for (const [body, msg] of [
      [{ ...base, number: 'F-2', rates: { 18: { net: 10 } } }, /VAT must be one of/],
      [{ ...base, number: 'F-3', rates: { 21: { net: 100, vat: 30 } } }, /doesn't match/],
      [{ ...base, number: 'F-4', rates: {} }, /at least one amount/],
      [{ ...base, supplier: '', rates: { 21: { net: 1 } } }, /supplier/],
      [{ ...base, rates: { 21: { net: 1 } } }, /already in the book/],
    ] as const) {
      const r = await add(body)
      expect(r.status).toBe(400)
      expect(r.body.error.message).toMatch(msg)
    }
    expect((await add({ ...base, number: 'F-5', rates: { 21: { net: 100, vat: 21.03 } } })).status).toBe(200)   // the supplier's rounding is fine
  })

  test('the purchase book and the VAT to pay for the month', async () => {
    const book = (await api('GET', `/purchases?month=${month}`, finance)).body.purchaseBook
    expect(book.rows.map((r: Json) => r.number)).toEqual(['F-1001', 'F-5'])
    expect(book.totals.vat).toBeCloseTo(215 + 21.03, 2)
    const sales = (await api('GET', `/fiscal/sales-book?month=${month}`, finance)).body.salesBook.totals.vat
    const vat = (await api('GET', `/fiscal/vat?month=${month}`, owner)).body.vat
    expect(vat).toMatchObject({ sales, purchases: book.totals.vat })
    expect(vat.payable).toBeCloseTo(sales - book.totals.vat, 2)
  })

  test('one typed in by mistake can be removed; it leaves the book', async () => {
    const id = (await api('GET', `/purchases?month=${month}`, finance)).body.purchaseBook.rows.find((r: Json) => r.number === 'F-5').id
    expect((await api('DELETE', `/purchases/${id}`, finance)).status).toBe(200)
    expect((await api('DELETE', `/purchases/${id}`, finance)).status).toBe(404)
    expect((await api('GET', `/purchases?month=${month}`, finance)).body.purchaseBook.rows).toHaveLength(1)
    expect((await add({ ...base, number: 'F-5', rates: { 21: { net: 1 } } })).status).toBe(200)        // the number is free again
  })

  test('only owner and finance', async () => {
    for (const tok of [manager, client]) {
      expect((await api('GET', `/purchases?month=${month}`, tok)).status).toBe(403)
      expect((await add({ ...base, number: 'X', rates: { 21: { net: 1 } } }, tok)).status).toBe(403)
      expect((await api('GET', `/fiscal/vat?month=${month}`, tok)).status).toBe(403)
    }
  })
})
