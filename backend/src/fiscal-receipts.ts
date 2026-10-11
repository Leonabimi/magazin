// fiscal-receipts.ts — fiscal receipts for sales to final consumers, shaped
// by ATK's "Specific Technical and Functional Requirements" for Electronic
// Fiscal Software (EFS). A business supplying only businesses doesn't need
// them (tax invoices cover it, fiscal-docs.ts); a distributor that also sells
// to individuals must report each such sale to ATK.
//
// Built so far: everything a receipt must say — seller NUI and VAT number, unit
// and POS number, operator, one line per item with the VAT letter (A exempt,
// C 0%, D 8%, E 18%), unit price to 4 decimals, VAT per rate, total excluding
// VAT, payment method, date and time, daily and running number, "e-receipt",
// "TEST" or "OFFLINE", and a QR code (receipt data | ECDSA signature). Also
// cancellation receipts linked to the original, the queue that resends
// receipts not yet accepted, and the seal in the fiscal register.
//
// What a driver does with a receipt:
//   - 'test': signs locally with this workspace's own P-256 key and marks the
//     receipt TEST. For trying the flow; never valid for a real sale.
//   - 'atk':  ATK's real service. It needs ATK certification, the non-public
//     protobuf spec and a per-device certificate (docs/FISCAL.md), so it
//     refuses with FISCAL_NOT_CERTIFIED until those exist.
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { db, tx } from './db.ts'
import type { Actor, Row } from './types.ts'
import { uid, money, nextSeq, unprocessable } from './util.ts'
import { logActivity } from './events.ts'
import { countryOf } from './countries.ts'
import { returnedByProduct } from './returns.ts'

export type FiscalMode = 'off' | 'test' | 'atk'
export const EFS_VERSION = 'Magazin EFS 0.1 (not certified)'

/** ATK's VAT letters: A exempt, C 0% (zero-rated), D 8%, E 18%. */
export const vatLetter = (rate: number, exempt = true) => (rate === 0 ? (exempt ? 'A' : 'C') : rate <= 8 ? 'D' : 'E')
const p4 = (n: number) => Math.round(n * 10000) / 10000

export interface ReceiptItem { name: string; sku: string; qty: number; unitPrice: number; value: number; vatLetter: string; vatRate: number; discountPct: number }
export interface Receipt {
  type: 'regular' | 'cancellation'
  seller: { nui: string | null; vatNumber: string | null; name: string; address: string | null; unit: string | null; pos: string | null }
  operator: { name: string; id: string | null }
  items: ReceiptItem[]
  vat: { letter: string; rate: number; base: number; amount: number }[]
  totalExclVat: number
  total: number
  payments: { method: 'cash' | 'later'; amount: number }[]
  issuedAt: string
  dailyNo: number
  number: number
  references: { number: number; issuedAt: string; reason: string } | null
  efs: string
  test: boolean
}

/** Local wall-clock time "YYYY-MM-DDTHH:MM:SS" in the workspace's time zone. */
function localNow(tz: string, at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`
}

/** Build the receipt for a delivered order. Pure apart from reading the rows it is given. */
export function buildReceipt(ws: Row, order: Row, lines: Row[], operator: { name: string; id: string | null }, cash: number, numbers: { dailyNo: number; number: number; issuedAt: string }, mode: FiscalMode): Receipt {
  const items: ReceiptItem[] = lines.map((l) => ({
    name: l.name_at_purchase, sku: l.sku, qty: l.qty, unitPrice: p4(l.unit_price), value: money(l.line_total),
    vatLetter: vatLetter(l.vat_rate), vatRate: l.vat_rate, discountPct: l.discount_pct || 0,
  }))
  const byRate = new Map<number, number>()
  for (const i of items) byRate.set(i.vatRate, (byRate.get(i.vatRate) || 0) + i.value)
  const vat = [...byRate].sort((a, b) => a[0] - b[0]).map(([rate, gross]) => {
    const base = money(gross / (1 + rate / 100))
    return { letter: vatLetter(rate), rate, base, amount: money(gross - base) }
  })
  const total = money(items.reduce((s, i) => s + i.value, 0))
  const paidCash = Math.min(money(cash), total)
  return {
    type: 'regular',
    seller: { nui: ws.vat_id || null, vatNumber: ws.vat_number || null, name: ws.name, address: ws.address || null, unit: ws.fiscal_unit || null, pos: ws.fiscal_pos || null },
    operator, items, vat,
    totalExclVat: money(vat.reduce((s, v) => s + v.base, 0)),
    total,
    payments: [...(paidCash > 0 ? [{ method: 'cash' as const, amount: paidCash }] : []), ...(total - paidCash > 0.004 ? [{ method: 'later' as const, amount: money(total - paidCash) }] : [])],
    issuedAt: numbers.issuedAt, dailyNo: numbers.dailyNo, number: numbers.number, references: null,
    efs: EFS_VERSION, test: mode === 'test',
  }
}

/** This workspace's test signing key (made on first use; test mode only). */
function testKey(workspaceId: string): string {
  const row = db.prepare('SELECT fiscal_key FROM workspaces WHERE id = ?').get(workspaceId) as { fiscal_key?: string }
  if (row?.fiscal_key) return row.fiscal_key
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  db.prepare('UPDATE workspaces SET fiscal_key = ? WHERE id = ?').run(pem, workspaceId)
  return pem
}

/** QR text: "<base64 receipt summary>|<base64 DER ECDSA signature>", the shape ATK's spec shows. */
export function qrFor(r: Receipt, privateKeyPem: string) {
  const summary = Buffer.from(JSON.stringify({ nui: r.seller.nui, pos: r.seller.pos, no: r.number, daily: r.dailyNo, at: r.issuedAt, type: r.type, total: r.total, vat: r.vat.map((v) => [v.letter, v.amount]), test: r.test })).toString('base64')
  const signature = sign('sha256', Buffer.from(summary), privateKeyPem).toString('base64')
  return { qr: `${summary}|${signature}`, signature }
}

export interface Driver { fiscalize(workspaceId: string, r: Receipt): { nuikf: string; qr: string; signature: string } }
export const DRIVERS: Record<Exclude<FiscalMode, 'off'>, Driver> = {
  test: {
    fiscalize(workspaceId, r) {
      const { qr, signature } = qrFor(r, testKey(workspaceId))
      return { nuikf: `TEST-${createHash('sha256').update(signature).digest('hex').slice(0, 20).toUpperCase()}`, qr, signature }
    },
  },
  atk: {
    fiscalize() {
      throw unprocessable('FISCAL_NOT_CERTIFIED', 'reporting to ATK needs a certified EFS, ATK\'s technical specification and this device\'s certificate — see docs/FISCAL.md')
    },
  },
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
function seal(workspaceId: string, id: string, code: string, content: string) {
  const prev = (db.prepare('SELECT hash FROM fiscal_journal WHERE workspace_id = ? ORDER BY seq DESC LIMIT 1').get(workspaceId) as { hash: string } | undefined)?.hash ?? '0'.repeat(64)
  const hash = sha(prev + content)
  db.prepare("INSERT INTO fiscal_journal (workspace_id, doc_type, doc_id, code, hash, prev_hash) VALUES (?, 'receipt', ?, ?, ?, ?)").run(workspaceId, id, code, hash, prev)
}
export const receiptCode = (number: number) => `FR-${String(number).padStart(8, '0')}`

function store(actor: Actor, order: Row | null, businessId: string, r: Receipt, mode: FiscalMode, refId: string | null) {
  const id = uid()
  const payload = JSON.stringify(r)
  db.prepare(`
    INSERT INTO fiscal_receipts (id, workspace_id, order_id, business_id, kind, ref_receipt_id, number, daily_no, issued_at, payload_json, status, mode, total)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(id, actor.workspaceId, order?.id ?? null, businessId, r.type, refId, r.number, r.dailyNo, r.issuedAt, payload, mode, r.total)
  seal(actor.workspaceId, id, receiptCode(r.number), payload)
  return id
}

/** On delivery to a final consumer: issue the receipt for what the consumer kept
 *  (goods given back at the door are not sold, returns.ts). Call inside tx(), after
 *  the returns are recorded; returns its id, or null when receipts are off or
 *  nothing was kept. */
export function issueReceipt(actor: Actor, order: Row, cash: number): string | null {
  const ws = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(actor.workspaceId)!
  const mode = (ws.fiscal_mode || 'off') as FiscalMode
  if (mode === 'off' || countryOf(actor.workspaceId).code !== 'XK') return null
  const back = returnedByProduct(order.id)
  const lines = (db.prepare('SELECT * FROM order_lines WHERE order_id = ?').all(order.id) as Row[])
    .map((l) => { const kept = l.qty - (back.get(l.product_id) ?? 0); return { ...l, qty: kept, line_total: money(l.unit_price * kept) } })
    .filter((l) => l.qty > 0)
  if (!lines.length) return null
  const tz = countryOf(actor.workspaceId).timeZone
  const issuedAt = localNow(tz)
  const numbers = { issuedAt, dailyNo: nextSeq(actor.workspaceId, `receipt:${issuedAt.slice(0, 10)}`, 1), number: nextSeq(actor.workspaceId, 'receipt', 1) }
  const r = buildReceipt(ws, order, lines, { name: actor.name || 'Operator', id: actor.userId ?? null }, cash, numbers, mode)
  return store(actor, order, order.business_id, r, mode, null)
}

/** A cancellation receipt for an issued one, with the reason, linked to it (spec item 11). */
export function cancelReceipt(actor: Actor, original: Row, reason: string): string {
  const ws = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(actor.workspaceId)!
  const orig: Receipt = JSON.parse(original.payload_json)
  const issuedAt = localNow(countryOf(actor.workspaceId).timeZone)
  const r: Receipt = {
    ...orig, type: 'cancellation', operator: { name: actor.name || 'Operator', id: actor.userId ?? null }, issuedAt,
    dailyNo: nextSeq(actor.workspaceId, `receipt:${issuedAt.slice(0, 10)}`, 1), number: nextSeq(actor.workspaceId, 'receipt', 1),
    references: { number: orig.number, issuedAt: orig.issuedAt, reason }, test: (ws.fiscal_mode || 'off') === 'test',
  }
  const id = store(actor, null, original.business_id, r, original.mode, original.id)
  db.prepare("UPDATE fiscal_receipts SET cancelled_by = ? WHERE id = ?").run(id, original.id)
  logActivity(actor, { kind: 'receipt.cancelled', severity: 'warning', message: `Fiscal receipt ${receiptCode(orig.number)} cancelled by ${receiptCode(r.number)} — ${reason}` })
  return id
}

/** Report pending receipts through their driver. Failures stay pending ("OFFLINE") and are retried. */
export function flushReceipts(workspaceId?: string) {
  const rows = db.prepare(`SELECT * FROM fiscal_receipts WHERE status = 'pending' ${workspaceId ? 'AND workspace_id = ?' : ''} ORDER BY number`).all(...(workspaceId ? [workspaceId] : [])) as Row[]
  const out: { id: string; status: string; error?: string }[] = []
  for (const row of rows) {
    const driver = DRIVERS[row.mode as Exclude<FiscalMode, 'off'>]
    try {
      const res = driver.fiscalize(row.workspace_id, JSON.parse(row.payload_json))
      tx(() => db.prepare("UPDATE fiscal_receipts SET status = 'fiscalized', nuikf = ?, qr = ?, signature = ?, fiscalized_at = datetime('now'), attempts = attempts + 1, last_error = NULL WHERE id = ?").run(res.nuikf, res.qr, res.signature, row.id))
      out.push({ id: row.id, status: 'fiscalized' })
    } catch (e) {
      db.prepare('UPDATE fiscal_receipts SET attempts = attempts + 1, last_error = ? WHERE id = ?').run((e as Error).message.slice(0, 300), row.id)
      out.push({ id: row.id, status: 'pending', error: (e as Error).message })
    }
  }
  return out
}

/** Retry the queue every minute while the server runs. */
export function scheduleReceiptQueue(log: (m: string) => void) {
  const run = () => {
    try { for (const r of flushReceipts()) if (r.error) log(`fiscal receipt ${r.id} still pending: ${r.error}`) } catch (e) { log(`fiscal queue failed: ${(e as Error).message}`) }
  }
  setInterval(run, 60_000).unref()
}
