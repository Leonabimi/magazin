// sales-book.test.ts — the monthly sales book (sales-book.ts): every invoice
// and credit note, buyer NUI/VAT number, taxable amount and VAT per rate,
// credit notes negative, totals that add up; who may read it (fin.vat).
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

describe('sales book', () => {
  let owner: string, client: string, manager: string, finance: string, driver: string
  const month = new Date().toISOString().slice(0, 7)
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
  })
  afterAll(async () => { await app?.close(); reseed() })

  const invoiced = async (lines: { productId: string; qty: number }[]) => {
    const o = (await api('POST', '/orders', client, { lines })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    return (await api('GET', '/invoices', finance)).body.invoices.find((i: Json) => i.order_id === o.id)
  }
  const book = async (q = `month=${month}`, tok = finance) => api('GET', `/fiscal/sales-book?${q}`, tok)

  test('each invoice of the month, with the buyer and VAT split per rate; credit notes negative', async () => {
    const products = (await api('GET', '/products', client)).body.products.filter((p: Json) => p.available > 10)
    const two = [products.find((p: Json) => p.vat_rate === 21), products.find((p: Json) => p.vat_rate !== 21)].filter(Boolean)
    const inv = await invoiced(two.map((p: Json) => ({ productId: p.id, qty: 2 })))
    const other = await invoiced([{ productId: two[0].id, qty: 1 }])
    await api('POST', `/invoices/${other.id}/void`, finance, { reason: 'wrong customer' })

    const b = (await book()).body.salesBook
    expect(b.rates).toEqual([21, 10, 4, 0])
    const row = b.rows.find((r: Json) => r.code === inv.code)
    expect(row).toMatchObject({ kind: 'invoice', buyer: 'Bar Cremat', total: inv.total, ref: null })
    const biz = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'Bar Cremat')
    expect(row.buyerNui).toBe(biz.vat_id || null)
    // per-rate parts add up to the invoice; each net is the gross without its VAT
    const parts = Object.values(row.rates) as { net: number; vat: number }[]
    expect(parts.reduce((s, x) => s + x.net + x.vat, 0)).toBeCloseTo(inv.total, 1)
    const p21 = two[0]
    expect(row.rates['21'].net).toBeCloseTo((p21.sale_price * 2) / 1.21, 1)

    const cn = b.rows.find((r: Json) => r.kind === 'credit_note')
    expect(cn).toMatchObject({ ref: other.code, total: -other.total })
    expect(cn.rates['21'].vat).toBeLessThan(0)
    // the voided invoice stays in the book; its credit note cancels it out
    expect(b.rows.some((r: Json) => r.code === other.code)).toBe(true)
    expect(b.totals.total).toBeCloseTo(b.rows.reduce((s: number, r: Json) => s + r.total, 0), 2)
    expect(b.totals.creditNotes).toBe(1)
    // rows are in issue order
    expect([...b.rows].map((r: Json) => r.date)).toEqual([...b.rows].map((r: Json) => r.date).sort())
  })

  test('a date range works too; other months are empty; bad input is refused', async () => {
    expect((await book('month=2001-01')).body.salesBook.rows).toEqual([])
    const today = new Date().toISOString().slice(0, 10)
    expect((await book(`from=${month}-01&to=${today}`)).body.salesBook.rows.length).toBeGreaterThan(0)
    for (const q of ['month=2026-13', 'from=2026-02-01', 'from=2026-03-01&to=2026-02-01', 'month=x']) expect((await book(q)).status).toBe(400)
  })

  test('owner and finance read it; managers, drivers and shops cannot', async () => {
    expect((await book(undefined, owner)).status).toBe(200)
    for (const tok of [driver, client, manager]) expect((await book(undefined, tok)).status).toBe(403)   // fin.vat only
  })
})
