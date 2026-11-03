// receipts.test.ts — fiscal receipts for deliveries to final consumers
// (fiscal-receipts.ts): content per ATK's spec, test-mode signing, numbering,
// cancellation receipts, the register, and what is refused; a seller with no ids
// set, and the queue retried every minute.
import { execFileSync } from 'node:child_process'
import { createPrivateKey, createPublicKey, verify } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { flushReceipts, scheduleReceiptQueue, vatLetter } from '../src/fiscal-receipts.ts'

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

test('ATK VAT letters: A exempt, D 8%, E 18%', () => {
  expect([vatLetter(0), vatLetter(0, false), vatLetter(8), vatLetter(18)]).toEqual(['A', 'C', 'D', 'E'])
})

describe('fiscal receipts', () => {
  let owner: string, client: string, manager: string, finance: string, wh: string, driver: string, biz: Json, product: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'),
      login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    // Receipts are a Kosovo rule: switch the (Spanish) fixture workspace over.
    await api('PATCH', '/workspace', owner, { country: 'XK', vatNumber: '330123456', fiscalUnit: '01', fiscalPos: '01' })
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    product = (await api('GET', '/products', client)).body.products.find((p: Json) => p.available > 20)
  })
  afterAll(async () => { await app?.close(); reseed() })

  const deliver = async (cash = 0) => {
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 2 }] })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    await api('POST', `/orders/${o.id}/pick`, wh)
    await api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Besnik', cashCollected: cash })
    return o
  }
  const receiptsOf = async (orderId: string) => (await api('GET', `/fiscal/receipts?orderId=${orderId}`, owner)).body.receipts

  test('no receipts while they are off, or for a business customer', async () => {
    expect(await receiptsOf((await deliver()).id)).toEqual([])
    await api('PATCH', '/workspace', owner, { fiscalMode: 'test' })
    expect(await receiptsOf((await deliver()).id)).toEqual([]) // Bar Cremat is still a business
  })

  test('live reporting to ATK is refused until the software is certified', async () => {
    const r = await api('PATCH', '/workspace', owner, { fiscalMode: 'atk' })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('FISCAL_NOT_CERTIFIED')
  })

  test('a delivery to a final consumer issues a signed TEST receipt with what ATK requires', async () => {
    await api('PATCH', `/businesses/${biz.id}`, owner, { kind: 'consumer' })
    const o = await deliver(10)
    const [r] = await receiptsOf(o.id)
    expect(r).toMatchObject({ kind: 'regular', mode: 'test', status: 'fiscalized', daily_no: expect.any(Number) })
    expect(r.code).toMatch(/^FR-\d{8}$/)
    expect(r.nuikf).toMatch(/^TEST-[0-9A-F]{20}$/)
    const rc = r.receipt
    expect(rc.seller).toMatchObject({ nui: 'ESB66123456', vatNumber: '330123456', unit: '01', pos: '01', name: 'Leon Distribució SL' })
    expect(rc.operator.name).toBe('Andreu Mas')
    expect(rc.items[0]).toMatchObject({ qty: 2, sku: product.sku, vatLetter: 'E' })
    expect(String(rc.items[0].unitPrice).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(4)
    expect(rc.total).toBeCloseTo(o.total, 2)
    expect(rc.totalExclVat + rc.vat.reduce((s: number, v: Json) => s + v.amount, 0)).toBeCloseTo(rc.total, 2)
    expect(rc.payments).toEqual([{ method: 'cash', amount: 10 }, { method: 'later', amount: Math.round((o.total - 10) * 100) / 100 }])
    expect(rc.issuedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
    expect(rc.test).toBe(true)

    // The QR is "<summary>|<signature>" and the signature verifies with this workspace's key.
    const [summary, sig] = r.qr.split('|')
    const pem = (db.prepare('SELECT fiscal_key FROM workspaces').get() as Json).fiscal_key
    expect(verify('sha256', Buffer.from(summary), createPublicKey(createPrivateKey(pem)), Buffer.from(sig, 'base64'))).toBe(true)
    expect(JSON.parse(Buffer.from(summary, 'base64').toString())).toMatchObject({ no: r.number, total: rc.total, test: true })
    // the private key never leaves the server
    expect(JSON.stringify((await api('GET', '/workspace', owner)).body)).not.toContain('PRIVATE KEY')
  })

  test('numbers run on; daily numbers count within the day', async () => {
    const a = (await receiptsOf((await deliver()).id))[0]
    const b = (await receiptsOf((await deliver()).id))[0]
    expect(b.number).toBe(a.number + 1)
    expect(b.daily_no).toBe(a.daily_no + 1)
  })

  test('a cancellation receipt references the original, with a reason; only once', async () => {
    const [orig] = await receiptsOf((await deliver()).id)
    expect((await api('POST', `/fiscal/receipts/${orig.id}/cancel`, finance, { reason: '' })).status).toBe(422)
    const c = (await api('POST', `/fiscal/receipts/${orig.id}/cancel`, finance, { reason: 'wrong customer' })).body.receipt
    expect(c).toMatchObject({ kind: 'cancellation', status: 'fiscalized', ref_receipt_id: orig.id })
    expect(c.receipt.references).toEqual({ number: orig.number, issuedAt: orig.issued_at, reason: 'wrong customer' })
    expect((await api('POST', `/fiscal/receipts/${orig.id}/cancel`, finance, { reason: 'again' })).body.error.code).toBe('ALREADY_CANCELLED')
    expect((await api('POST', `/fiscal/receipts/${c.id}/cancel`, finance, { reason: 'x y z' })).body.error.code).toBe('WRONG_KIND')
    expect((await api('POST', `/fiscal/receipts/${orig.id}/cancel`, driver, { reason: 'x y z' })).status).toBe(403)
  })

  test('receipts are sealed in the register, which notices a changed one', async () => {
    expect((await api('GET', '/fiscal/journal', owner)).body.journal.ok).toBe(true)
    const r = db.prepare("SELECT id, number, payload_json FROM fiscal_receipts ORDER BY number LIMIT 1").get() as Json
    db.prepare('UPDATE fiscal_receipts SET payload_json = ? WHERE id = ?').run(r.payload_json.replace('"qty":2', '"qty":1'), r.id)
    const j = (await api('GET', '/fiscal/journal', owner)).body.journal
    expect(j.ok).toBe(false)
    expect(j.problems[0]).toMatch(/^FR-\d{8}: the document was changed after it was issued$/)
    db.prepare('UPDATE fiscal_receipts SET payload_json = ? WHERE id = ?').run(r.payload_json, r.id)
  })

  test('the consumer sees its own receipts only', async () => {
    const mine = (await api('GET', '/fiscal/receipts', client)).body.receipts
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((r: Json) => r.business_id === biz.id)).toBe(true)
  })

  test('one receipt by its id: Finance and the consumer it was issued to; another shop gets 404', async () => {
    const [r] = (await api('GET', '/fiscal/receipts', client)).body.receipts
    expect((await api('GET', `/fiscal/receipts/${r.id}`, finance)).body.receipt.id).toBe(r.id)
    expect((await api('GET', `/fiscal/receipts/${r.id}`, client)).body.receipt.number).toBe(r.number)
    const xamp = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'El Xampanyet')
    await api('POST', `/businesses/${xamp.id}/contacts`, owner, { name: 'Rosa', email: 'rosa.receipts@xampanyet.cat', password: 'demo1234' })
    const other = await login('rosa.receipts@xampanyet.cat', 'client')
    expect((await api('GET', `/fiscal/receipts/${r.id}`, other)).status).toBe(404)
    expect((await api('GET', '/fiscal/receipts/no-such-id', finance)).status).toBe(404)
    expect((await api('GET', `/fiscal/receipts/${r.id}`, wh)).status).toBe(403)
  })

  test('a receipt that can\'t be reported stays pending with the reason, and is tried again', () => {
    // Only reachable once live ATK reporting exists; until then its driver refuses.
    const pending = db.prepare("SELECT id FROM fiscal_receipts WHERE status = 'fiscalized' ORDER BY number DESC LIMIT 1").get() as { id: string }
    db.prepare("UPDATE fiscal_receipts SET status = 'pending', mode = 'atk' WHERE id = ?").run(pending.id)
    const out = flushReceipts()
    expect(out).toEqual([{ id: pending.id, status: 'pending', error: expect.stringContaining('certified') }])
    const row = db.prepare('SELECT status, attempts, last_error FROM fiscal_receipts WHERE id = ?').get(pending.id) as Json
    expect(row).toMatchObject({ status: 'pending', last_error: expect.stringContaining('certified') })
    flushReceipts()
    expect((db.prepare('SELECT attempts FROM fiscal_receipts WHERE id = ?').get(pending.id) as Json).attempts).toBe(row.attempts + 1)
  })
  test('a seller with no tax ids, address, unit or POS set: the receipt carries them as empty, not invented', async () => {
    const ws = db.prepare('SELECT id, vat_id, vat_number, address, fiscal_unit, fiscal_pos FROM workspaces WHERE name = ?').get('Leon Distribució SL') as Json
    db.prepare('UPDATE workspaces SET vat_id = NULL, vat_number = NULL, address = NULL, fiscal_unit = NULL, fiscal_pos = NULL WHERE id = ?').run(ws.id)
    try {
      const o = await deliver(0)
      const [r] = await receiptsOf(o.id)
      const row = db.prepare('SELECT payload_json FROM fiscal_receipts WHERE id = ?').get(r.id) as { payload_json: string }
      expect(JSON.parse(row.payload_json).seller).toEqual({ nui: null, vatNumber: null, name: 'Leon Distribució SL', address: null, unit: null, pos: null })
    } finally {
      db.prepare('UPDATE workspaces SET vat_id = ?, vat_number = ?, address = ?, fiscal_unit = ?, fiscal_pos = ? WHERE id = ?').run(ws.vat_id, ws.vat_number, ws.address, ws.fiscal_unit, ws.fiscal_pos, ws.id)
    }
  })

  test('the queue is retried every minute and says what is still pending', () => {
    vi.useFakeTimers()
    try {
      const said: string[] = []
      scheduleReceiptQueue((m) => said.push(m))
      vi.advanceTimersByTime(60_000)
      expect(said.length).toBeGreaterThan(0)
      expect(said[0]).toMatch(/^fiscal receipt \S+ still pending: .*certified/)
    } finally { vi.useRealTimers() }
  })
})
