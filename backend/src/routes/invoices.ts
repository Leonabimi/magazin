// routes/invoices.ts — AR: invoices, payments, credit notes, and the fiscal
// register check. Invoices are issued at the Finance step (fiscal-docs.ts):
// they are never edited; "void" issues a credit note that cancels one. A
// payment booked by mistake is undone (POST /payments/:id/undo), never deleted.
import type { FastifyInstance } from 'fastify'
import type { Auth, IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import {
  money, badRequest, notFound, unprocessable, oneOf } from '../util.ts'
import { countryOf } from '../countries.ts'
import { localToday } from '../delivery.ts'
import type { FastifyRequest } from 'fastify'
import { authenticate, requirePerm } from '../auth.ts'
import { applyPayment, paymentOf, undoBlock, undoPayment } from '../payments.ts'
import type { PaymentRow } from '../payments.ts'
import { issueCreditNote, verifyJournal } from '../fiscal-docs.ts'
import { cancelInWarehouse } from './orders.ts'
import { useCredit } from '../shop-credit.ts'

// 'credit' pays from the shop's credit (shop-credit.ts): not money received.
const METHODS = ['transfer', 'cash', 'card', 'cheque', 'direct_debit', 'other', 'credit']

/** Days sales outstanding: what shops owe now, in days of the last 90 days'
 *  invoicing. null when nothing was invoiced in that time. */
export function dsoDays(workspaceId: string): number | null {
  const r = db.prepare<[string, string], { owed: number; billed: number }>(`
    SELECT
      (SELECT COALESCE(SUM(total - amount_paid - amount_credited), 0) FROM invoices WHERE workspace_id = ? AND status IN ('open','draft')) AS owed,
      (SELECT COALESCE(SUM(total), 0) FROM invoices WHERE workspace_id = ? AND status <> 'void' AND issue_date >= date('now', '-90 days')) AS billed
  `).get(workspaceId, workspaceId)!
  return r.billed > 0 ? Math.round(r.owed / (r.billed / 90)) : null
}

/** Today where the workspace is (Kosovo time): from midnight to 01:00/02:00 the UTC day is still yesterday. */
const todayIn = (workspaceId: string) => localToday(new Date(), countryOf(workspaceId).timeZone)

/** An invoice as the app reads it; `today` (the workspace's day) says whether it is overdue. */
function outInvoice(row: Row, today: string) {
  const overdue =
    (row.status === 'open' || row.status === 'draft') &&
    row.due_date && row.due_date < today &&
    row.amount_paid + row.amount_credited < row.total
  return {
    id: row.id,
    code: row.code,
    order_id: row.order_id,
    order_code: row.order_code || null,
    business_id: row.business_id,
    business_name: row.business_name,
    business_email: row.business_email || null,
    business_address: row.business_address || null,
    business_city: row.business_city || null,
    business_vat_id: row.business_vat_id || null,
    issue_date: row.issue_date,
    due_date: row.due_date,
    supply_date: row.supply_date || null,
    sealed: !!row.hash,
    credit_note: row.credit_code ? { id: row.credit_id, code: row.credit_code, issue_date: row.credit_date, reason: row.credit_reason } : null,
    subtotal: row.subtotal,
    vat_total: row.vat_total,
    total: row.total,
    amount_paid: row.amount_paid,
    // Of amount_paid, what was paid from the shop's credit (not money received).
    credit_used: money(row.credit_used || 0),
    // Goods returned at delivery, credited by credit notes (returns.ts).
    amount_credited: row.amount_credited || 0,
    returns: row.return_notes ? JSON.parse(row.return_notes) : [],
    // A credit note cancelled it (void); goods returned after it was paid can't make it negative: that is the shop's credit.
    balance: row.status === 'void' ? 0 : Math.max(0, money(row.total - row.amount_paid - (row.amount_credited || 0))),
    status: row.status,
    overdue: !!overdue,
    created_at: row.created_at,
  }
}

const JOINED = `
  SELECT i.*, b.name AS business_name, b.email AS business_email, b.address AS business_address,
         b.city AS business_city, b.vat_id AS business_vat_id, o.code AS order_code,
         cn.id AS credit_id, cn.code AS credit_code, cn.issue_date AS credit_date, cn.reason AS credit_reason,
         (SELECT json_group_array(json_object('id', r.id, 'code', r.code, 'issue_date', r.issue_date, 'total', r.total))
            FROM credit_notes r WHERE r.invoice_id = i.id AND r.kind = 'return') AS return_notes,
         (SELECT TOTAL(p.amount) FROM payments p WHERE p.invoice_id = i.id AND p.method = 'credit' AND p.undone_at IS NULL) AS credit_used
  FROM invoices i JOIN businesses b ON b.id = i.business_id
  LEFT JOIN orders o ON o.id = i.order_id
  LEFT JOIN credit_notes cn ON cn.invoice_id = i.id AND cn.kind = 'cancel'
  WHERE i.workspace_id = ?
`

// Staff need fin.view; a client login may read its own business's invoices
// (the handlers below scope client_user to req.auth.businessId).
const finView = requirePerm('fin.view')
async function finViewOrOwn(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') return
  return finView(req)
}

/**
 * One invoice with its lines, payments and the parties it was issued between:
 * what its page shows and what is printed (GET /invoices/:id; a driver's van
 * sale, routes/van.ts). null when it isn't this workspace's. The caller checks
 * who may read it.
 */
export function invoiceDetail(auth: Auth, invoiceId: string) {
  const row = db.prepare(`${JOINED} AND i.id = ?`).get(auth.workspaceId, invoiceId)
  if (!row) return null
  const lines = db.prepare(`
    SELECT sku, name_at_purchase AS description, qty, unit_price, vat_rate, line_total, discount_pct
    FROM order_lines WHERE order_id = ?
  `).all(row.order_id || '')
  // Undone payments stay in the list, marked. Staff who record payments also
  // get why they can't undo one (undo_blocked, payments.ts → undoBlock); a
  // shop's login doesn't get Finance's reason.
  const own = auth.memberType === 'client_user'
  const canPay = !own && (auth.memberType === 'owner' || auth.perms.has('fin.payment'))
  const payments = db.prepare(`
    SELECT p.*, i.status AS invoice_status, i.code AS invoice_code, u.name AS undone_by_name FROM payments p
    JOIN invoices i ON i.id = p.invoice_id LEFT JOIN users u ON u.id = p.undone_by
    WHERE p.invoice_id = ? ORDER BY p.created_at
  `).all(row.id).map((p) => ({
    id: p.id, method: p.method, amount: p.amount, received_on: p.received_on, reference: p.reference,
    undone_on: p.undone_on ?? null,
    ...(own ? {} : { undo_reason: p.undo_reason ?? null, undone_by: p.undone_by_name ?? null }),
    ...(canPay ? { undo_blocked: undoBlock(auth, p as PaymentRow) } : {}),
  }))
  // Who issued it and to whom: the parties frozen when it was issued (an
  // invoice issued before that existed falls back to today's details).
  const ws = db.prepare('SELECT name, vat_id, vat_number, address, phone, email, iban, invoice_note, exempt_note FROM workspaces WHERE id = ?')
    .get(auth.workspaceId)!
  const frozen = row.seller_json ? JSON.parse(row.seller_json) : null
  const supplier = frozen
    ? { name: frozen.name, vat_id: frozen.nui, vat_number: frozen.vatNumber, address: frozen.address, phone: frozen.phone, email: frozen.email, iban: frozen.iban, invoice_note: ws.invoice_note, exempt_note: ws.exempt_note }
    : ws
  const customer = row.buyer_json ? JSON.parse(row.buyer_json) : null
  return { invoice: outInvoice(row, todayIn(auth.workspaceId)), lines, payments, supplier, customer }
}

export default async function invoiceRoutes(app: FastifyInstance) {
  // ── GET /invoices ──
  app.get('/invoices', { preHandler: finViewOrOwn }, async (req) => {
    let rows
    if (req.auth.memberType === 'client_user') {
      rows = db.prepare(`${JOINED} AND i.business_id = ? ORDER BY i.created_at DESC`)
        .all(req.auth.workspaceId, req.auth.businessId)
    } else {
      rows = db.prepare(`${JOINED} ORDER BY i.created_at DESC`).all(req.auth.workspaceId)
    }
    const day = todayIn(req.auth.workspaceId)
    return { invoices: rows.map((r) => outInvoice(r, day)) }
  })

  // ── GET /invoices/:id ──
  app.get<{ Params: IdParams }>('/invoices/:id', { preHandler: finViewOrOwn }, async (req) => {
    const out = invoiceDetail(req.auth, req.params.id)
    if (!out || (req.auth.memberType === 'client_user' && out.invoice.business_id !== req.auth.businessId)) throw notFound('invoice not found')
    return out
  })

  // ── POST /invoices/:id/payments ──
  app.post<{ Params: IdParams; Body: JsonBody }>('/invoices/:id/payments', { preHandler: requirePerm('fin.payment') }, async (req) => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!inv) throw notFound('invoice not found')
    if (inv.status === 'void') throw unprocessable('INVOICE_VOID', 'cannot record a payment against a void invoice')
    if (inv.status === 'paid') throw unprocessable('INVOICE_PAID', 'invoice is already fully paid')
    const b: JsonBody = req.body ?? {}
    const amount = money(b.amount)
    const balance = money(inv.total - inv.amount_paid - inv.amount_credited)
    if (!(amount > 0)) throw badRequest('amount must be greater than 0')
    if (amount > balance + 0.001) throw badRequest(`amount exceeds the outstanding balance (€${balance.toFixed(2)})`)
    const method = oneOf(METHODS, b.method) ? b.method : 'transfer'
    const reference = b.reference ? String(b.reference).slice(0, 100) : null

    const result = tx(() => {
      // From the shop's credit: checked against what it has, and taken out of it.
      if (method === 'credit') useCredit(req.auth, inv, amount, reference)
      else applyPayment(req.auth, inv, amount, method, reference)
      return db.prepare(`${JOINED} AND i.id = ?`).get(req.auth.workspaceId, inv.id)!
    })
    return { ok: true, invoice: outInvoice(result, todayIn(req.auth.workspaceId)) }
  })

  // ── POST /payments/:id/undo ── a payment booked by mistake: { reason }
  app.post<{ Params: IdParams; Body: JsonBody }>('/payments/:id/undo', { preHandler: requirePerm('fin.payment') }, async (req) => {
    const p = paymentOf(req.auth.workspaceId, req.params.id)
    if (!p) throw notFound('payment not found')
    const result = tx(() => {
      undoPayment(req.auth, p, req.body?.reason)
      return p.invoice_id ? db.prepare(`${JOINED} AND i.id = ?`).get(req.auth.workspaceId, p.invoice_id) : undefined
    })
    return { ok: true, invoice: result ? outInvoice(result, todayIn(req.auth.workspaceId)) : null }
  })

  // ── POST /invoices/:id/void ── cancels the invoice with a credit note
  app.post<{ Params: IdParams; Body: JsonBody }>('/invoices/:id/void', { preHandler: requirePerm('fin.invoice') }, async (req) => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!inv) throw notFound('invoice not found')
    if (inv.status === 'void') return { ok: true }
    // What was already paid becomes the shop's credit (issueCreditNote). Returns
    // were credited already, so a full credit note would count them twice.
    if (inv.amount_credited > 0) throw unprocessable('INVOICE_HAS_RETURNS', 'part of this invoice was already credited for returned goods')
    // Without its invoice an order must not leave the warehouse: there is no step
    // that issues a new one, and cash collected for it would have nothing to pay.
    // Still in the warehouse → the order is cancelled with it. Out for delivery →
    // the driver records what the shop refuses. Delivered → the credit note
    // cancels what the shop owes.
    const order = inv.order_id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(inv.order_id) : undefined
    if (order?.stage === 'delivery') throw unprocessable('ORDER_OUT_FOR_DELIVERY', 'this order is out for delivery — record what the shop refuses at the door, or void the invoice once it is delivered')
    const reason = String(req.body?.reason ?? '').trim().slice(0, 300) || 'cancelled'
    const credit = tx(() => {
      const cn = issueCreditNote(req.auth, inv, reason)
      if (order && ['pending', 'approved', 'picking'].includes(order.stage)) cancelInWarehouse(req.auth, order, `invoice ${inv.code} cancelled: ${reason}`.slice(0, 200))
      return cn
    })
    return { ok: true, creditNote: { id: credit.id, code: credit.code }, orderCancelled: !!order && ['pending', 'approved', 'picking'].includes(order.stage), credited: credit.toCredit }
  })

  // ── GET /credit-notes ── and one with its frozen parties and lines
  app.get('/credit-notes', { preHandler: finViewOrOwn }, async (req) => {
    const own = req.auth.memberType === 'client_user'
    const rows = db.prepare(`
      SELECT cn.id, cn.code, cn.issue_date, cn.reason, cn.subtotal, cn.vat_total, cn.total, cn.business_id, b.name AS business_name, i.code AS invoice_code, i.id AS invoice_id
      FROM credit_notes cn JOIN businesses b ON b.id = cn.business_id JOIN invoices i ON i.id = cn.invoice_id
      WHERE cn.workspace_id = ? ${own ? 'AND cn.business_id = ?' : ''} ORDER BY cn.created_at DESC
    `).all(...[req.auth.workspaceId, ...(own ? [req.auth.businessId] : [])])
    return { creditNotes: rows }
  })
  app.get<{ Params: IdParams }>('/credit-notes/:id', { preHandler: finViewOrOwn }, async (req) => {
    const c = db.prepare('SELECT cn.*, i.code AS invoice_code, i.issue_date AS invoice_date FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE cn.id = ? AND cn.workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!c || (req.auth.memberType === 'client_user' && c.business_id !== req.auth.businessId)) throw notFound('credit note not found')
    const { lines_json, seller_json, buyer_json, ...rest } = c
    return { creditNote: rest, lines: JSON.parse(lines_json), seller: JSON.parse(seller_json), buyer: JSON.parse(buyer_json) }
  })

  // ── GET /fiscal/journal ── recompute the register: any issued document changed since?
  app.get('/fiscal/journal', { preHandler: requirePerm('fin.view') }, async (req) => {
    return { journal: verifyJournal(req.auth.workspaceId) }
  })

  // ── GET /receivables/aging ── 0-30 / 31-60 / 61-90 / 90+ buckets + DSO
  app.get('/receivables/aging', { preHandler: requirePerm('fin.view') }, async (req) => {
    const rows = db.prepare(`
      ${JOINED} AND i.status IN ('open','draft') AND i.amount_paid + i.amount_credited < i.total
    `).all(req.auth.workspaceId)
    const buckets: Record<string, number> = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 }
    const day = todayIn(req.auth.workspaceId)
    const now = Date.parse(day)
    for (const r of rows) {
      const days = Math.max(0, Math.round((now - Date.parse(r.due_date || r.issue_date || day)) / 86400000))
      const bal = r.total - r.amount_paid - r.amount_credited
      if (days <= 30) buckets['0-30'] += bal
      else if (days <= 60) buckets['31-60'] += bal
      else if (days <= 90) buckets['61-90'] += bal
      else buckets['90+'] += bal
    }
    for (const k of Object.keys(buckets)) buckets[k] = money(buckets[k])
    return { buckets, outstanding: money(Object.values(buckets).reduce((a, b) => a + b, 0)), dso: dsoDays(req.auth.workspaceId) }
  })
}
