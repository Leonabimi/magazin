// shop-credit.ts — money the distributor owes a shop: the shop_credits ledger.
//
// A shop gains credit when it has paid more than it ends up owing:
//   - return:   goods it gave back at delivery were already paid for
//               (fiscal-docs.ts → issueReturnCreditNote: the part of the credit
//               note above what was still due on the invoice);
//   - cancel:   a paid invoice was cancelled by a credit note (issueCreditNote:
//               what had been paid on it), by a void or an order cancel;
//   - overpaid: the driver took more cash at the door than was due
//               (routes/orders.ts → deliver): the extra is a cash payment
//               without an invoice, so the driver's cash count includes it.
// The credit is used on a later invoice (POST /invoices/:id/payments with
// method 'credit': a payment that is not money received) or paid back
// (POST /businesses/:id/credit/refund). Cash typed by mistake at the door is
// taken back by a correction (POST /businesses/:id/credit/correct): only from an
// 'overpaid' row, with a reason, and the driver's cash for that day drops with it.
// A use of credit that is undone (payments.ts → undoPayment) gives it back:
// an 'unapplied' row with that payment.
//
// Rows are never changed (schema.sql triggers). Available credit is the sum of
// a shop's rows and never goes below 0: every use is checked inside the same
// transaction. businesses.balance stays what the shop owes and is never
// negative; credit is kept apart from it.
import { db } from './db.ts'
import { badRequest, money, notFound, uid, unprocessable } from './util.ts'
import { logActivity } from './events.ts'
import { applyPayment } from './payments.ts'
import { countryOf } from './countries.ts'
import { localToday } from './delivery.ts'
import type { Actor, Row } from './types.ts'

export type CreditKind = 'return' | 'cancel' | 'overpaid' | 'applied' | 'refund' | 'correction' | 'unapplied'

export interface CreditMovement {
  id: string
  kind: CreditKind
  /** + credit gained, − credit used or paid back. */
  amount: number
  /** The workspace's day it happened. */
  on: string
  at: string
  invoice_code: string | null
  credit_note_code: string | null
  order_code: string | null
  /** A refund: cash or transfer. */
  method: string | null
  reference: string | null
  /** Staff only: Finance's note and who recorded it. */
  note?: string | null
  by_name?: string | null
  /** Staff only, on an 'overpaid' row: how much of it a correction may still take back. */
  correctable?: number
}

const todayIn = (workspaceId: string) => localToday(new Date(), countryOf(workspaceId).timeZone)
const nameOf = (businessId: string) => (db.prepare<[string], { name: string }>('SELECT name FROM businesses WHERE id = ?').get(businessId))?.name ?? ''

/** What the shop can use or be paid back now. */
export function availableCredit(workspaceId: string, businessId: string): number {
  const r = db.prepare<[string, string], { s: number }>('SELECT TOTAL(amount) AS s FROM shop_credits WHERE workspace_id = ? AND business_id = ?').get(workspaceId, businessId)!
  return Math.max(0, money(r.s))
}

interface Movement {
  businessId: string; amount: number; kind: CreditKind
  invoiceId?: string | null; creditNoteId?: string | null; paymentId?: string | null
  method?: 'cash' | 'transfer' | null; reference?: string | null; note?: string | null; on?: string
}
function insert(actor: Actor, m: Movement) {
  db.prepare(`
    INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, invoice_id, credit_note_id, payment_id, method, reference, note, on_date, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(uid(), actor.workspaceId, m.businessId, money(m.amount), m.kind, m.invoiceId ?? null, m.creditNoteId ?? null, m.paymentId ?? null,
    m.method ?? null, m.reference ?? null, m.note ?? null, m.on ?? todayIn(actor.workspaceId), actor.userId ?? null)
}

/** The shop gains credit; `ref` names the invoice (return, cancel) or the order (overpaid). Call inside tx(). */
export function gainCredit(actor: Actor, m: Movement & { kind: 'return' | 'cancel' | 'overpaid'; ref: string }) {
  insert(actor, m)
  const a = money(m.amount).toFixed(2), name = nameOf(m.businessId)
  logActivity(actor, {
    kind: 'credit.added', severity: 'warning',
    message: m.kind === 'return' ? `Shop credit €${a} for ${name}: goods returned on ${m.ref} were already paid`
      : m.kind === 'cancel' ? `Shop credit €${a} for ${name}: ${m.ref} was cancelled after it was paid`
      : `Shop credit €${a} for ${name}: cash above what was due on ${m.ref}`,
    ref: { type: 'business', id: m.businessId },
  })
}

/**
 * Cash the driver took above what was due on the order: a cash payment
 * without an invoice, on the day and order of the delivery (so the driver's
 * day counts it, cash.ts), and the same amount as the shop's credit. Call
 * inside the delivery's tx().
 */
export function creditOverpaid(actor: Actor, order: Row, amount: number, on: string) {
  const paymentId = uid()
  db.prepare(`
    INSERT INTO payments (id, workspace_id, invoice_id, business_id, method, amount, received_on, reference, recorded_by, order_id)
    VALUES (?, ?, NULL, ?, 'cash', ?, ?, ?, ?, ?)
  `).run(paymentId, actor.workspaceId, order.business_id, money(amount), on, `${order.code} · delivery · above what was due`, actor.userId ?? null, order.id)
  gainCredit(actor, { kind: 'overpaid', businessId: order.business_id, amount, paymentId, on, ref: order.code })
}

const notEnough = (available: number) =>
  unprocessable('NOT_ENOUGH_CREDIT', 'the shop does not have that much credit', { available })

/**
 * Pay part of an invoice from the shop's credit: a 'credit' payment through
 * applyPayment (so the invoice and the shop's balance move as for any
 * payment), and the same amount out of the credit. The caller checks the
 * amount against what is due. Call inside tx().
 */
export function useCredit(actor: Actor, inv: Row, amount: number, reference: string | null) {
  const available = availableCredit(actor.workspaceId, inv.business_id)
  if (amount > available + 0.001) throw notEnough(available)
  applyPayment(actor, inv, amount, 'credit', reference)
  const payment = db.prepare<[string], { id: string }>("SELECT id FROM payments WHERE invoice_id = ? AND method = 'credit' ORDER BY rowid DESC LIMIT 1").get(inv.id)!
  insert(actor, { businessId: inv.business_id, amount: -amount, kind: 'applied', invoiceId: inv.id, paymentId: payment.id, reference })
  logActivity(actor, {
    kind: 'credit.used', severity: 'ok',
    message: `Shop credit €${money(amount).toFixed(2)} used on ${inv.code} (${nameOf(inv.business_id)})`,
    ref: { type: 'invoice', id: inv.id, code: inv.code },
  })
}

/** The shop's credit paid back to it, in cash or by bank transfer. Call inside tx(). */
export function refundCredit(actor: Actor, businessId: string, amount: number, method: 'cash' | 'transfer', reference: string | null, note: string | null) {
  const available = availableCredit(actor.workspaceId, businessId)
  if (amount > available + 0.001) throw notEnough(available)
  insert(actor, { businessId, amount: -amount, kind: 'refund', method, reference, note })
  const a = money(amount).toFixed(2), name = nameOf(businessId)
  logActivity(actor, {
    kind: 'credit.refunded', severity: 'ok',
    message: method === 'cash' ? `Shop credit €${a} paid back to ${name} in cash`
      : `Shop credit €${a} paid back to ${name} by bank transfer`,
    ref: { type: 'business', id: businessId },
  })
}

/** What of each 'overpaid' row (by its payment) corrections have not taken back yet. */
function correctableOf(workspaceId: string, businessId: string): Map<string, number> {
  const rows = db.prepare<[string, string], { id: string; left: number }>(`
    SELECT o.id, o.amount + TOTAL(c.amount) AS left FROM shop_credits o
    LEFT JOIN shop_credits c ON c.payment_id = o.payment_id AND c.kind = 'correction' AND c.workspace_id = o.workspace_id
    WHERE o.workspace_id = ? AND o.business_id = ? AND o.kind = 'overpaid'
    GROUP BY o.id
  `).all(workspaceId, businessId)
  return new Map(rows.map((r) => [r.id, Math.max(0, money(r.left))]))
}

/**
 * Take back credit from cash typed by mistake at the door: the driver entered
 * more than they took, so the 'overpaid' credit and that much of the door-cash
 * payment never existed. Only from an 'overpaid' row of this shop, at most what
 * is left of it and what the shop still has, with a reason. The driver's cash
 * for the payment's day drops by the same amount (cash.ts nets corrections out);
 * a day already counted keeps its count, with the expected total and the
 * difference moved by the correction. Call inside tx().
 */
export function correctOverpaid(actor: Actor, businessId: string, creditId: string, amount: number, note: string) {
  const row = db.prepare<[string, string, string], Row>(`
    SELECT sc.*, p.received_on, p.recorded_by, o.code AS order_code FROM shop_credits sc
    LEFT JOIN payments p ON p.id = sc.payment_id LEFT JOIN orders o ON o.id = p.order_id
    WHERE sc.id = ? AND sc.workspace_id = ? AND sc.business_id = ?
  `).get(creditId, actor.workspaceId, businessId)
  if (!row) throw notFound('credit not found')
  if (row.kind !== 'overpaid') throw unprocessable('NOT_DOOR_CASH', 'only cash above what was due at a delivery can be corrected')
  if (note.length < 3) throw badRequest('say why the amount was wrong')
  const left = correctableOf(actor.workspaceId, businessId).get(row.id) ?? 0
  if (amount > left + 0.001) throw unprocessable('CORRECTION_TOO_LARGE', 'that is more than is left of this cash', { left })
  const available = availableCredit(actor.workspaceId, businessId)
  if (amount > available + 0.001) throw notEnough(available)
  insert(actor, { businessId, amount: -amount, kind: 'correction', paymentId: row.payment_id, note })
  // A day already counted: the count stays, the total it was compared with moves.
  db.prepare(`
    UPDATE cash_handovers SET expected = ROUND(expected - ?, 2), difference = ROUND(difference + ?, 2)
    WHERE workspace_id = ? AND driver_user_id = ? AND day = ? AND confirmed_at IS NOT NULL
  `).run(amount, amount, actor.workspaceId, row.recorded_by, row.received_on)
  logActivity(actor, {
    kind: 'credit.corrected', severity: 'warning',
    message: `Shop credit €${money(amount).toFixed(2)} for ${nameOf(businessId)} taken back: cash on ${row.order_code ?? '—'} was entered by mistake — ${note}`,
    ref: { type: 'business', id: businessId },
  })
}

/** The shop's credit now and its movements, newest first. A shop's own login doesn't get Finance's notes or names. */
export function creditOf(workspaceId: string, businessId: string, forShop: boolean): { available: number; movements: CreditMovement[] } {
  const rows = db.prepare<[string, string], Row>(`
    SELECT sc.id, sc.kind, sc.amount, sc.on_date, sc.created_at, sc.method, sc.reference, sc.note,
           i.code AS invoice_code, cn.code AS credit_note_code, o.code AS order_code, u.name AS by_name
    FROM shop_credits sc
    LEFT JOIN invoices i ON i.id = sc.invoice_id
    LEFT JOIN credit_notes cn ON cn.id = sc.credit_note_id
    LEFT JOIN payments p ON p.id = sc.payment_id
    LEFT JOIN orders o ON o.id = COALESCE(p.order_id, i.order_id)
    LEFT JOIN users u ON u.id = sc.created_by
    WHERE sc.workspace_id = ? AND sc.business_id = ?
    ORDER BY sc.created_at DESC, sc.rowid DESC LIMIT 500
  `).all(workspaceId, businessId)
  const correctable = forShop ? null : correctableOf(workspaceId, businessId)
  return {
    available: availableCredit(workspaceId, businessId),
    movements: rows.map((r) => ({
      id: r.id, kind: r.kind, amount: money(r.amount), on: r.on_date, at: r.created_at,
      invoice_code: r.invoice_code, credit_note_code: r.credit_note_code, order_code: r.order_code,
      method: r.method, reference: r.reference,
      ...(forShop ? {} : { note: r.note, by_name: r.by_name }),
      ...(correctable && r.kind === 'overpaid' ? { correctable: correctable.get(r.id) ?? 0 } : {}),
    })),
  }
}
