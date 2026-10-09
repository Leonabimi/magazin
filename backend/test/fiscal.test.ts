// fiscal.test.ts — tax invoices and credit notes as Kosovo's VAT law asks
// (sequential numbers, frozen parties, corrections only by credit note) and
// the append-only, hash-chained register that proves nothing was changed.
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

describe('tax invoices and credit notes', () => {
  let owner: string, client: string, manager: string, finance: string, product: Json, biz: Json
  const year = String(new Date().getFullYear())
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance] = await Promise.all([login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff')])
    product = (await api('GET', '/products', client)).body.products.find((p: Json) => p.available > 20)
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
  })
  afterAll(async () => { await app?.close(); reseed() })

  /** Place and approve an order as the shop; returns it ready to invoice. */
  const approved = async () => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }] })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    return o
  }
  const invoiceOf = async (orderId: string) => (await api('POST', `/orders/${orderId}/invoice`, finance)).body.invoice

  test('numbers run INV-<year>-00001, 00002… in issue order, with no gap for orders cancelled before invoicing', async () => {
    const a = await approved()
    const cancelled = await approved()
    await api('POST', `/orders/${cancelled.id}/cancel`, manager, { reason: 'shop changed its mind' })
    const b = await approved()
    const ib = await invoiceOf(b.id) // issued first even though placed later
    const ia = await invoiceOf(a.id)
    expect(ib.code).toBe(`INV-${year}-00001`)
    expect(ia.code).toBe(`INV-${year}-00002`)
  })

  test("the seller's and buyer's details are frozen when the invoice is issued", async () => {
    await api('PATCH', '/workspace', owner, { vatNumber: '330123456' })
    await api('PATCH', `/businesses/${biz.id}`, owner, { address: 'Carrer Vell 1', vatNumber: '330999111' })
    const o = await approved()
    const inv = await invoiceOf(o.id)
    await api('PATCH', `/businesses/${biz.id}`, owner, { address: 'Carrer Nou 99' })
    await api('PATCH', '/workspace', owner, { name: 'Leon Renamed SL' })
    const r = (await api('GET', `/invoices/${inv.id}`, owner)).body
    expect(r.customer).toMatchObject({ name: 'Bar Cremat', address: 'Carrer Vell 1', vatNumber: '330999111' })
    expect(r.supplier).toMatchObject({ name: 'Leon Distribució SL', vat_number: '330123456' })
    expect(r.invoice.sealed).toBe(true)
  })

  test('voiding issues a numbered credit note that references the invoice and clears the balance', async () => {
    const o = await approved()
    const inv = { ...(await invoiceOf(o.id)), total: o.total }
    const before = (db.prepare('SELECT balance FROM businesses WHERE id = ?').get(biz.id) as Json).balance
    const r = await api('POST', `/invoices/${inv.id}/void`, finance, { reason: 'wrong prices' })
    expect(r.body.creditNote.code).toBe(`CN-${year}-00001`)
    const after = (db.prepare('SELECT balance FROM businesses WHERE id = ?').get(biz.id) as Json).balance
    expect(after).toBeCloseTo(before - inv.total, 2)
    const got = (await api('GET', `/invoices/${inv.id}`, owner)).body.invoice
    expect(got).toMatchObject({ status: 'void', credit_note: expect.objectContaining({ code: `CN-${year}-00001`, reason: 'wrong prices' }) })
    const cn = (await api('GET', `/credit-notes/${r.body.creditNote.id}`, owner)).body
    expect(cn.creditNote).toMatchObject({ invoice_code: inv.code, total: inv.total })
    expect(cn.lines).toHaveLength(1)
  })

  test('cancelling an invoiced order also goes through a credit note', async () => {
    const o = await approved()
    const inv = await invoiceOf(o.id)
    await api('POST', `/orders/${o.id}/cancel`, manager, { reason: 'out of stock' })
    const got = (await api('GET', `/invoices/${inv.id}`, owner)).body.invoice
    expect(got.status).toBe('void')
    expect(got.credit_note.reason).toMatch(/cancelled: out of stock/)
  })

  test('the register verifies, notices a changed invoice, and refuses edits to itself', async () => {
    const ok = (await api('GET', '/fiscal/journal', owner)).body.journal
    expect(ok).toMatchObject({ ok: true, problems: [] })
    expect(ok.documents).toBeGreaterThanOrEqual(6)
    expect(ok.beforeRegister).toBeGreaterThan(0) // the fixture's invoices predate the register

    const victim = db.prepare("SELECT id, code, total FROM invoices WHERE hash IS NOT NULL ORDER BY created_at LIMIT 1").get() as Json
    db.prepare('UPDATE invoices SET total = total + 100 WHERE id = ?').run(victim.id)
    const bad = (await api('GET', '/fiscal/journal', owner)).body.journal
    expect(bad.ok).toBe(false)
    expect(bad.problems).toEqual([`${victim.code}: the document was changed after it was issued`])
    db.prepare('UPDATE invoices SET total = ? WHERE id = ?').run(victim.total, victim.id)

    expect(() => db.prepare('UPDATE fiscal_journal SET hash = ?').run('x')).toThrow(/append-only/)
    expect(() => db.prepare('DELETE FROM fiscal_journal').run()).toThrow(/append-only/)
    expect((await api('GET', '/fiscal/journal', client)).status).toBe(403)
  })

  test('a shop sees only its own credit notes', async () => {
    const mine = (await api('GET', '/credit-notes', client)).body.creditNotes
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((c: Json) => c.business_id === biz.id)).toBe(true)
    const xamp = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'El Xampanyet')
    await api('POST', `/businesses/${xamp.id}/contacts`, owner, { name: 'Rosa', email: 'rosa.fiscal@xampanyet.cat', password: 'demo1234' })
    const other = await login('rosa.fiscal@xampanyet.cat', 'client')
    expect((await api('GET', '/credit-notes', other)).body.creditNotes).toEqual([])
    expect((await api('GET', `/credit-notes/${mine[0].id}`, other)).status).toBe(404)
  })
})
