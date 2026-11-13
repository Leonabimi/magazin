// fiscal-edges.test.ts — the fiscal register and documents in the cases the
// usual flow never makes: the register's check reports a broken chain and a
// missing document (someone working on the database directly); an invoice from
// an older database (no frozen parties, no order) is still cancelled by a credit
// note with today's parties; and receipts stop when the workspace leaves Kosovo.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db, migrate } from '../src/db.ts'
import { verifyJournal } from '../src/fiscal-docs.ts'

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

describe('fiscal documents in unusual cases', () => {
  let owner: string, manager: string, finance: string, wh: string, driver: string, client: string, ws: string
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, manager, finance, wh, driver, client] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
    ws = (await api('GET', '/me', owner)).body.workspace.id
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('an invoice from an older database (no frozen parties, no order) is still cancelled with a credit note', async () => {
    const inv = db.prepare("SELECT id, code FROM invoices WHERE workspace_id = ? AND status = 'open' LIMIT 1").get(ws) as { id: string; code: string }
    db.pragma('foreign_keys = OFF')
    db.prepare('UPDATE invoices SET seller_json = NULL, buyer_json = NULL, order_id = NULL WHERE id = ?').run(inv.id)
    db.pragma('foreign_keys = ON')
    const r = await api('POST', `/invoices/${inv.id}/void`, owner, { reason: 'from before the register' })
    expect(r.status).toBe(200)
    const cn = db.prepare('SELECT seller_json, buyer_json FROM credit_notes WHERE invoice_id = ?').get(inv.id) as { seller_json: string; buyer_json: string }
    expect(JSON.parse(cn.seller_json).name).toBe('Leon Distribució SL')
    expect(JSON.parse(cn.buyer_json).name).toBeTruthy()
  })

  test("the register's check reports a document that is gone and a chain broken by hand", async () => {
    // Two documents in the register: one more credit note.
    const another = db.prepare("SELECT id FROM invoices WHERE workspace_id = ? AND status = 'open' LIMIT 1").get(ws) as { id: string }
    expect((await api('POST', `/invoices/${another.id}/void`, owner, { reason: 'for the register test' })).status).toBe(200)
    expect(verifyJournal(ws).problems.filter((p) => /missing|chain/.test(p))).toEqual([])
    const [first, second] = db.prepare('SELECT seq, code, doc_id, doc_type FROM fiscal_journal WHERE workspace_id = ? ORDER BY seq LIMIT 2').all(ws) as { seq: number; code: string; doc_id: string; doc_type: string }[]
    db.exec('DROP TRIGGER IF EXISTS fiscal_journal_no_update')
    db.pragma('foreign_keys = OFF')
    try {
      db.prepare("UPDATE fiscal_journal SET prev_hash = 'tampered' WHERE workspace_id = ? AND seq = ?").run(ws, second.seq)
      db.prepare(`DELETE FROM ${first.doc_type === 'invoice' ? 'invoices' : 'credit_notes'} WHERE id = ?`).run(first.doc_id)
      const { ok, problems } = verifyJournal(ws)
      expect(ok).toBe(false)
      expect(problems).toEqual(expect.arrayContaining([`${first.code}: the document is missing`, `${second.code}: the chain is broken before this entry`]))
    } finally {
      db.pragma('foreign_keys = ON')
      migrate()                                     // the register's guard comes back
    }
    expect(() => db.prepare('UPDATE fiscal_journal SET prev_hash = prev_hash WHERE workspace_id = ?').run(ws)).toThrow()
  })

  test('receipts stop when the workspace is no longer in Kosovo, even in test mode', async () => {
    await api('PATCH', '/workspace', owner, { country: 'XK', vatNumber: '330123456', fiscalUnit: '01', fiscalPos: '01' })
    expect((await api('PATCH', '/workspace', owner, { fiscalMode: 'test' })).status).toBe(200)
    const biz = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    await api('PATCH', `/businesses/${biz.id}`, owner, { kind: 'consumer' })
    expect((await api('PATCH', '/workspace', owner, { country: 'ES' })).status).toBe(200)
    const product = (await api('GET', '/products', client)).body.products.find((p: Json) => p.available > 20)
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }] })).body.order
    for (const [tok, step] of [[manager, 'approve'], [finance, 'invoice'], [wh, 'pick']] as const) await api('POST', `/orders/${o.id}/${step}`, tok)
    await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: db.prepare("SELECT id FROM users WHERE email = 'andreu@leon.es'").pluck().get() })
    expect((await api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Besnik', cashCollected: 5 })).status).toBe(200)
    expect((await api('GET', `/fiscal/receipts?orderId=${o.id}`, owner)).body.receipts).toEqual([])
  })
})
