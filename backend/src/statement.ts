// statement.ts — a shop's account statement (kartela e klientit) for a period:
// the balance it started with, every invoice (+), credit note (−) and payment
// (−) in date order with the running balance, the closing balance, and what
// is still unpaid today by how late it is. A cancelled invoice shows with the
// credit note that cancelled it, so the two net to zero, as in the books.
//
// Shop credit (shop-credit.ts): a balance below 0 is what the distributor owes
// the shop. Credit paid back to it is a debit line (refund, +). Credit used on
// an invoice is a 'credit' payment, but no money moved and that credit was
// already counted when it arose (the credit note, the payment above what was
// due), so it shows as a line for the record (credit_applied, its `amount`)
// that leaves the balance as it was.
//
// A payment undone (payments.ts → undoPayment) keeps its line on the day it was
// received, and a 'payment_undone' debit on the day it was undone puts the
// money back on what the shop owes. Undoing a use of shop credit gives the credit
// back: a line for the record (its `amount`) that moves no balance, like the use.
import { db } from './db.ts'
import { money } from './util.ts'

export interface StatementLine {
  date: string
  kind: 'invoice' | 'credit_note' | 'payment' | 'credit_applied' | 'refund' | 'correction' | 'payment_undone'
  code: string
  /** The invoice a credit note, payment or use of credit belongs to (cash taken
   *  at the door above what was due: its order); a refund's reference. */
  ref: string | null
  /** How a payment or refund was paid. */
  method: string | null
  debit: number
  credit: number
  /** credit_applied: the shop credit used; payment_undone of a use of credit: the credit given back (neither moves the balance). */
  amount?: number
  balance: number
}

export interface Statement {
  business: { id: string; name: string; address: string | null; city: string | null; nui: string | null; paymentTermsDays: number }
  from: string
  to: string
  opening: number
  lines: StatementLine[]
  closing: number
  totals: { debit: number; credit: number }
  /** Unpaid today, by days past the due date. */
  aging: { notDue: number; d1_30: number; d31_60: number; d61_90: number; d90: number }
  asOf: string
}

type Move = Omit<StatementLine, 'balance'> & { seq: number }

function movements(workspaceId: string, businessId: string): Move[] {
  const inv = db.prepare(`
    SELECT issue_date AS date, code, total FROM invoices
    WHERE workspace_id = ? AND business_id = ? AND status != 'draft' AND issue_date IS NOT NULL
  `).all(workspaceId, businessId) as { date: string; code: string; total: number }[]
  const cn = db.prepare(`
    SELECT c.issue_date AS date, c.code, c.total, i.code AS ref FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id
    WHERE c.workspace_id = ? AND c.business_id = ?
  `).all(workspaceId, businessId) as { date: string; code: string; total: number; ref: string }[]
  const pay = db.prepare(`
    SELECT p.received_on AS date, p.amount, p.method, COALESCE(i.code, o.code) AS ref, p.undone_on FROM payments p
    LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN orders o ON o.id = p.order_id
    WHERE p.workspace_id = ? AND p.business_id = ? ORDER BY p.created_at
  `).all(workspaceId, businessId) as { date: string; amount: number; method: string; ref: string | null; undone_on: string | null }[]
  const refunds = db.prepare(`
    SELECT on_date AS date, -amount AS amount, method, reference FROM shop_credits
    WHERE workspace_id = ? AND business_id = ? AND kind = 'refund' ORDER BY created_at
  `).all(workspaceId, businessId) as { date: string; amount: number; method: string | null; reference: string | null }[]
  // Door cash entered by mistake, taken back (shop-credit.ts → correctOverpaid): it undoes part of a payment.
  const corrections = db.prepare(`
    SELECT sc.on_date AS date, -sc.amount AS amount, o.code AS ref FROM shop_credits sc
    LEFT JOIN payments p ON p.id = sc.payment_id LEFT JOIN orders o ON o.id = p.order_id
    WHERE sc.workspace_id = ? AND sc.business_id = ? AND sc.kind = 'correction' ORDER BY sc.created_at
  `).all(workspaceId, businessId) as { date: string; amount: number; ref: string | null }[]
  // On one day: invoices first, then credit notes, payments, credit used, refunds, corrections, undos.
  const moves: Move[] = [
    ...inv.map((r) => ({ date: r.date, kind: 'invoice' as const, code: r.code, ref: null, method: null, debit: money(r.total), credit: 0, seq: 0 })),
    ...cn.map((r) => ({ date: r.date, kind: 'credit_note' as const, code: r.code, ref: r.ref, method: null, debit: 0, credit: money(r.total), seq: 1 })),
    ...pay.map((r) => r.method === 'credit'
      ? { date: r.date, kind: 'credit_applied' as const, code: '', ref: r.ref, method: r.method, debit: 0, credit: 0, amount: money(r.amount), seq: 3 }
      : { date: r.date, kind: 'payment' as const, code: '', ref: r.ref, method: r.method, debit: 0, credit: money(r.amount), seq: 2 }),
    ...refunds.map((r) => ({ date: r.date, kind: 'refund' as const, code: '', ref: r.reference, method: r.method, debit: money(r.amount), credit: 0, seq: 4 })),
    ...corrections.map((r) => ({ date: r.date, kind: 'correction' as const, code: '', ref: r.ref, method: null, debit: money(r.amount), credit: 0, seq: 5 })),
    ...pay.filter((r) => r.undone_on).map((r) => r.method === 'credit'
      ? { date: r.undone_on!, kind: 'payment_undone' as const, code: '', ref: r.ref, method: r.method, debit: 0, credit: 0, amount: money(r.amount), seq: 6 }
      : { date: r.undone_on!, kind: 'payment_undone' as const, code: '', ref: r.ref, method: r.method, debit: money(r.amount), credit: 0, seq: 6 }),
  ]
  return moves.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq || a.code.localeCompare(b.code))
}

/** The statement of one shop of this workspace, or null when it isn't one. */
export function statementOf(workspaceId: string, businessId: string, from: string, to: string, today: string): Statement | null {
  const b = db.prepare('SELECT id, name, address, city, vat_id, payment_terms_days FROM businesses WHERE id = ? AND workspace_id = ?')
    .get(businessId, workspaceId) as { id: string; name: string; address: string | null; city: string | null; vat_id: string | null; payment_terms_days: number } | undefined
  if (!b) return null
  const all = movements(workspaceId, businessId)
  let balance = money(all.filter((m) => m.date < from).reduce((s, m) => s + m.debit - m.credit, 0))
  const opening = balance
  const lines: StatementLine[] = all.filter((m) => m.date >= from && m.date <= to).map(({ seq: _seq, ...m }) => {
    balance = money(balance + m.debit - m.credit)
    return { ...m, balance }
  })
  const aging = { notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 }
  const open = db.prepare(`
    SELECT due_date, total - amount_paid - amount_credited AS due FROM invoices
    WHERE workspace_id = ? AND business_id = ? AND status IN ('open') AND total - amount_paid - amount_credited > 0.004
  `).all(workspaceId, businessId) as { due_date: string | null; due: number }[]
  const now = Date.parse(today)
  for (const r of open) {
    const late = r.due_date ? Math.round((now - Date.parse(r.due_date)) / 86_400_000) : 0
    const k = late <= 0 ? 'notDue' : late <= 30 ? 'd1_30' : late <= 60 ? 'd31_60' : late <= 90 ? 'd61_90' : 'd90'
    aging[k] = money(aging[k] + r.due)
  }
  return {
    business: { id: b.id, name: b.name, address: b.address, city: b.city, nui: b.vat_id, paymentTermsDays: b.payment_terms_days },
    from, to, opening, lines, closing: balance,
    totals: { debit: money(lines.reduce((s, l) => s + l.debit, 0)), credit: money(lines.reduce((s, l) => s + l.credit, 0)) },
    aging, asOf: today,
  }
}
