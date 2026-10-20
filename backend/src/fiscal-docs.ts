// fiscal-docs.ts — tax invoices and credit notes the way Kosovo's VAT law
// (Law No. 05/L-037, Articles 44–46 and the credit-note article) asks for:
//   - a sequential number per workspace and year, without gaps, in issue order:
//     INV-2026-00001 for invoices, CN-2026-00001 for credit notes (the counter
//     moves inside the same transaction, so a failed issue leaves no hole);
//   - the seller's and the buyer's details (name, address, NUI, VAT number)
//     frozen into the document when it is issued, so a later change to the
//     shop's address does not rewrite an old invoice;
//   - corrections only by a credit note that references the invoice (never by
//     editing or deleting it);
//   - every issued document sealed in fiscal_journal: an append-only register
//     where each entry's SHA-256 covers the document and the previous entry's
//     hash. The database refuses updates and deletes on that table (triggers
//     in schema.sql), and verifyJournal() recomputes the chain, so any change
//     to an issued document shows up. ATK's technical requirements ask fiscal
//     software for exactly this: unchangeable records, auditable corrections.
// Fiscal receipts for final consumers (ATK's Electronic Fiscal Software) are
// in fiscal-receipts.ts; they are sealed in the same register.
import { createHash } from 'node:crypto'
import { db } from './db.ts'
import type { Actor, Row } from './types.ts'
import { uid, money, nextSeq, addDays } from './util.ts'
import { logActivity, orderEvent } from './events.ts'
import { countryOf } from './countries.ts'
import { localToday } from './delivery.ts'
import { gainCredit } from './shop-credit.ts'

export interface Party { name: string; address: string | null; city?: string | null; nui: string | null; vatNumber: string | null; email?: string | null; phone?: string | null; iban?: string | null }
export interface DocLine { sku: string; description: string; qty: number; unit_price: number; vat_rate: number; line_total: number; discount_pct: number }

const seller = (workspaceId: string): Party => {
  const w = db.prepare('SELECT name, vat_id, vat_number, address, phone, email, iban FROM workspaces WHERE id = ?').get(workspaceId)!
  return { name: w.name, address: w.address || null, nui: w.vat_id || null, vatNumber: w.vat_number || null, phone: w.phone || null, email: w.email || null, iban: w.iban || null }
}
const buyer = (businessId: string): Party => {
  const b = db.prepare('SELECT name, address, city, vat_id, vat_number, email, phone FROM businesses WHERE id = ?').get(businessId)!
  return { name: b.name, address: b.address || null, city: b.city || null, nui: b.vat_id || null, vatNumber: b.vat_number || null, email: b.email || null, phone: b.phone || null }
}
const linesOf = (orderId: string): DocLine[] => db.prepare(
  'SELECT sku, name_at_purchase AS description, qty, unit_price, vat_rate, line_total, discount_pct FROM order_lines WHERE order_id = ?').all(orderId) as DocLine[]

/** The canonical text a document's hash covers: the fields the law requires, in a fixed order. */
export function canonical(doc: { kind: string; code: string; issue_date: string; supply_date?: string | null; seller: Party; buyer: Party; lines: DocLine[]; subtotal: number; vat_total: number; total: number; ref?: string | null }) {
  const p = (x: Party) => [x.name, x.address ?? '', x.nui ?? '', x.vatNumber ?? '']
  return JSON.stringify([
    doc.kind, doc.code, doc.issue_date, doc.supply_date ?? '', p(doc.seller), p(doc.buyer),
    doc.lines.map((l) => [l.sku, l.description, l.qty, l.unit_price, l.vat_rate, l.line_total, l.discount_pct ?? 0]),
    doc.subtotal, doc.vat_total, doc.total, doc.ref ?? '',
  ])
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

/** Seal a document into the register; returns its hash. Call inside tx(). */
function seal(workspaceId: string, docType: 'invoice' | 'credit_note', docId: string, code: string, content: string) {
  const prev = db.prepare('SELECT hash FROM fiscal_journal WHERE workspace_id = ? ORDER BY seq DESC LIMIT 1').get(workspaceId) as { hash: string } | undefined
  const prevHash = prev?.hash ?? '0'.repeat(64)
  const hash = sha(prevHash + content)
  db.prepare('INSERT INTO fiscal_journal (workspace_id, doc_type, doc_id, code, hash, prev_hash) VALUES (?, ?, ?, ?, ?, ?)')
    .run(workspaceId, docType, docId, code, hash, prevHash)
  return hash
}

const yearOf = (workspaceId: string) => localToday(new Date(), countryOf(workspaceId).timeZone)

/** Issue the tax invoice for an order (the Finance step). Call inside tx(). */
export function issueInvoice(actor: Actor, order: Row): { id: string; code: string } {
  const issue = yearOf(actor.workspaceId)
  const year = issue.slice(0, 4)
  const code = `INV-${year}-${String(nextSeq(actor.workspaceId, `invoice:${year}`, 1)).padStart(5, '0')}`
  const terms = (db.prepare('SELECT payment_terms_days FROM businesses WHERE id = ?').get(order.business_id) as { payment_terms_days?: number })?.payment_terms_days ?? 30
  const s = seller(actor.workspaceId), b = buyer(order.business_id), lines = linesOf(order.id)
  // The date of supply is the delivery day when it is known and differs from today (Art. 45 §1.7).
  const supply = order.delivery_date && order.delivery_date !== issue ? order.delivery_date : null
  const id = uid()
  db.prepare(`
    INSERT INTO invoices (id, workspace_id, code, business_id, order_id, status, issue_date, due_date, supply_date, subtotal, vat_total, total, seller_json, buyer_json)
    VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, actor.workspaceId, code, order.business_id, order.id, issue, addDays(issue, terms), supply, order.subtotal, order.vat_total, order.total, JSON.stringify(s), JSON.stringify(b))
  const hash = seal(actor.workspaceId, 'invoice', id, code, canonical({ kind: 'invoice', code, issue_date: issue, supply_date: supply, seller: s, buyer: b, lines, subtotal: order.subtotal, vat_total: order.vat_total, total: order.total }))
  db.prepare('UPDATE invoices SET hash = ? WHERE id = ?').run(hash, id)
  return { id, code }
}

/**
 * Cancel an invoice with a credit note for its full amount. What the shop had
 * already paid on it is owed back: it becomes the shop's credit
 * (shop-credit.ts), returned as `toCredit`. The order then owes nothing, so it
 * gets an event (the apps' delta sync brings it back). Call inside tx().
 */
export function issueCreditNote(actor: Actor, inv: Row, reason: string): { id: string; code: string; toCredit: number } {
  const issue = yearOf(actor.workspaceId)
  const year = issue.slice(0, 4)
  const code = `CN-${year}-${String(nextSeq(actor.workspaceId, `credit:${year}`, 1)).padStart(5, '0')}`
  // The credit note repeats the invoice's frozen parties and lines.
  const s: Party = inv.seller_json ? JSON.parse(inv.seller_json) : seller(actor.workspaceId)
  const b: Party = inv.buyer_json ? JSON.parse(inv.buyer_json) : buyer(inv.business_id)
  const lines = inv.order_id ? linesOf(inv.order_id) : []
  const id = uid()
  db.prepare(`
    INSERT INTO credit_notes (id, workspace_id, code, invoice_id, business_id, issue_date, reason, subtotal, vat_total, total, lines_json, seller_json, buyer_json, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, actor.workspaceId, code, inv.id, inv.business_id, issue, reason, inv.subtotal, inv.vat_total, inv.total, JSON.stringify(lines), JSON.stringify(s), JSON.stringify(b), actor.userId ?? null)
  const hash = seal(actor.workspaceId, 'credit_note', id, code, canonical({ kind: 'credit_note', code, issue_date: issue, seller: s, buyer: b, lines, subtotal: inv.subtotal, vat_total: inv.vat_total, total: inv.total, ref: inv.code }))
  db.prepare('UPDATE credit_notes SET hash = ? WHERE id = ?').run(hash, id)
  db.prepare("UPDATE invoices SET status = 'void' WHERE id = ?").run(inv.id)
  db.prepare('UPDATE businesses SET balance = MAX(0, balance - ?) WHERE id = ?').run(money(inv.total - inv.amount_paid - (inv.amount_credited || 0)), inv.business_id)
  logActivity(actor, { kind: 'invoice.credited', severity: 'warning', message: `Credit note ${code} cancels invoice ${inv.code} — ${reason}`, ref: { type: 'credit_note', id, code } })
  if (inv.order_id) orderEvent(inv.order_id, actor, { kind: 'invoice_cancelled', payload: { invoice: inv.code, credit_note: code } })
  const toCredit = money(inv.amount_paid)
  if (toCredit > 0.004) gainCredit(actor, { kind: 'cancel', businessId: inv.business_id, amount: toCredit, invoiceId: inv.id, creditNoteId: id, ref: inv.code })
  return { id, code, toCredit }
}

/**
 * Credit part of an invoice: the goods the shop gave back at delivery
 * (returns.ts). The invoice stays valid; what is due drops by the credit note's
 * total (`amount_credited`), and an invoice credited in full with nothing paid
 * counts as cancelled. When the shop had already paid for the goods it gave
 * back, the part above what was still due becomes its credit (shop-credit.ts).
 * Prices are VAT-inclusive, as on the order. Call inside tx().
 */
export function issueReturnCreditNote(actor: Actor, inv: Row, returned: { sku: string; description: string; qty: number; unit_price: number; vat_rate: number; discount_pct: number }[], reason: string): { id: string; code: string; total: number } {
  const issue = yearOf(actor.workspaceId)
  const year = issue.slice(0, 4)
  const code = `CN-${year}-${String(nextSeq(actor.workspaceId, `credit:${year}`, 1)).padStart(5, '0')}`
  const s: Party = inv.seller_json ? JSON.parse(inv.seller_json) : seller(actor.workspaceId)
  const b: Party = inv.buyer_json ? JSON.parse(inv.buyer_json) : buyer(inv.business_id)
  const lines: DocLine[] = returned.map((l) => ({ ...l, line_total: money(l.unit_price * l.qty) }))
  let net = 0
  for (const l of lines) net += l.line_total / (1 + l.vat_rate / 100)
  const total = money(lines.reduce((sum, l) => sum + l.line_total, 0))
  const subtotal = money(net), vatTotal = money(total - net)
  const id = uid()
  db.prepare(`
    INSERT INTO credit_notes (id, workspace_id, code, invoice_id, business_id, issue_date, reason, subtotal, vat_total, total, lines_json, seller_json, buyer_json, created_by, kind)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'return')
  `).run(id, actor.workspaceId, code, inv.id, inv.business_id, issue, reason, subtotal, vatTotal, total, JSON.stringify(lines), JSON.stringify(s), JSON.stringify(b), actor.userId ?? null)
  const hash = seal(actor.workspaceId, 'credit_note', id, code, canonical({ kind: 'credit_note', code, issue_date: issue, seller: s, buyer: b, lines, subtotal, vat_total: vatTotal, total, ref: inv.code }))
  db.prepare('UPDATE credit_notes SET hash = ? WHERE id = ?').run(hash, id)
  const due = money(inv.total - inv.amount_paid - (inv.amount_credited || 0))
  const credited = money((inv.amount_credited || 0) + total)
  const settled = inv.amount_paid + credited >= inv.total - 0.001
  const status = !settled ? inv.status : inv.amount_paid > 0 ? 'paid' : 'void'
  db.prepare('UPDATE invoices SET amount_credited = ?, status = ? WHERE id = ?').run(credited, status, inv.id)
  db.prepare('UPDATE businesses SET balance = MAX(0, balance - ?) WHERE id = ?').run(Math.min(total, Math.max(0, due)), inv.business_id)
  logActivity(actor, { kind: 'invoice.credited', severity: 'warning', message: `Credit note ${code} for ${inv.code}: €${total.toFixed(2)} — ${reason}`, ref: { type: 'credit_note', id, code } })
  const excess = money(total - Math.max(0, due))
  if (excess > 0.004) gainCredit(actor, { kind: 'return', businessId: inv.business_id, amount: excess, invoiceId: inv.id, creditNoteId: id, ref: inv.code })
  return { id, code, total }
}

/** SQL: a credit note cancelled the invoice of the order `order` (table or alias), so nothing of it was sold. */
export const invoiceCancelledSql = (order: string) =>
  `EXISTS (SELECT 1 FROM invoices ci JOIN credit_notes ccn ON ccn.invoice_id = ci.id AND ccn.kind = 'cancel' WHERE ci.order_id = ${order}.id)`

/** Recompute every hash in the register and compare it with the documents. */
export function verifyJournal(workspaceId: string) {
  const entries = db.prepare('SELECT * FROM fiscal_journal WHERE workspace_id = ? ORDER BY seq').all(workspaceId) as Row[]
  let prev = '0'.repeat(64)
  const problems: string[] = []
  for (const e of entries) {
    if (e.prev_hash !== prev) problems.push(`${e.code}: the chain is broken before this entry`)
    let content: string | null = null
    if (e.doc_type === 'invoice') {
      const i = db.prepare('SELECT * FROM invoices WHERE id = ?').get(e.doc_id)
      if (i) content = canonical({ kind: 'invoice', code: i.code, issue_date: i.issue_date, supply_date: i.supply_date, seller: JSON.parse(i.seller_json), buyer: JSON.parse(i.buyer_json), lines: i.order_id ? linesOf(i.order_id) : [], subtotal: i.subtotal, vat_total: i.vat_total, total: i.total })
    } else {
      const c = db.prepare('SELECT cn.*, i.code AS invoice_code FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE cn.id = ?').get(e.doc_id)
      if (c) content = canonical({ kind: 'credit_note', code: c.code, issue_date: c.issue_date, seller: JSON.parse(c.seller_json), buyer: JSON.parse(c.buyer_json), lines: JSON.parse(c.lines_json), subtotal: c.subtotal, vat_total: c.vat_total, total: c.total, ref: c.invoice_code })
    }
    if (e.doc_type === 'receipt') {
      const r = db.prepare('SELECT payload_json FROM fiscal_receipts WHERE id = ?').get(e.doc_id) as { payload_json: string } | undefined
      if (r) content = r.payload_json
    }
    if (content == null) problems.push(`${e.code}: the document is missing`)
    else if (sha(e.prev_hash + content) !== e.hash) problems.push(`${e.code}: the document was changed after it was issued`)
    prev = e.hash
  }
  const before = (db.prepare('SELECT COUNT(*) AS n FROM invoices WHERE workspace_id = ? AND hash IS NULL').get(workspaceId) as { n: number }).n
  return { ok: problems.length === 0, documents: entries.length, problems, beforeRegister: before, lastHash: prev }
}
