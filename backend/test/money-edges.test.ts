// money-edges.test.ts — payments and the purchase book with input they can't
// take: paying an invoice that is already paid or with nothing, cancelling one
// that is already cancelled (answered as done, nothing issued twice), and a
// supplier invoice with no number, a date that isn't one, or negative amounts.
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

describe('money with input it can not take', () => {
  let owner: string, finance: string, invoices: Json[]
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, finance] = await Promise.all([login('owner@leon.es', 'owner'), login('nuria@leon.es', 'staff')])
    invoices = (await api('GET', '/invoices', finance)).body.invoices
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('paying an invoice already paid, or paying nothing, is refused', async () => {
    const paid = invoices.find((i) => i.status === 'paid')
    const r = await api('POST', `/invoices/${paid.id}/payments`, finance, { amount: 5, method: 'cash' })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('INVOICE_PAID')
    const open = invoices.find((i) => i.status === 'open')
    for (const amount of [0, -3, 'abc']) expect((await api('POST', `/invoices/${open.id}/payments`, finance, { amount, method: 'cash' })).body.error.message).toBe('amount must be greater than 0')
  })

  test('an invoice cancelled twice is cancelled once: one credit note', async () => {
    const open = invoices.filter((i) => i.status === 'open').at(-1)
    expect((await api('POST', `/invoices/${open.id}/void`, owner, { reason: 'wrong shop' })).status).toBe(200)
    expect((await api('POST', `/invoices/${open.id}/void`, owner, { reason: 'again' })).body).toEqual({ ok: true })
    expect(db.prepare('SELECT COUNT(*) AS n FROM credit_notes WHERE invoice_id = ?').get(open.id)).toEqual({ n: 1 })
  })

  test('a supplier invoice needs a number and a real date; amounts can not be negative; empty rates are left out', async () => {
    const add = (body: Json) => api('POST', '/purchases', finance, { supplier: 'Birra Peja SH.A.', number: 'F-1', date: '2026-10-12', rates: { 21: { net: 100 } }, ...body })
    expect((await add({ number: '  ' })).body.error.message).toBe('the invoice number is required')
    expect((await add({ date: '12.10.2026' })).body.error.message).toBe('date must be YYYY-MM-DD')
    expect((await add({ rates: { 21: { net: -10 } } })).body.error.message).toBe('amounts cannot be negative')
    const ok = await add({ number: 'F-2', rates: { 21: { net: 100 }, 10: { net: 0 } } })
    expect(ok.status).toBe(200)
    expect(Object.keys(ok.body.purchase.rates)).toEqual(['21'])
  })
})
