// routes/billing.ts — subscription billing (billing.ts): the operator's Clients
// page (OPERATOR_EMAILS) and the Owner's own subscription.
import type { FastifyInstance } from 'fastify'
import { db } from '../db.ts'
import { badRequest, forbidden, notFound, conflict, nowIso, money } from '../util.ts'
import { requireAuth, requireOperator } from '../auth.ts'
import { logActivity } from '../events.ts'
import { billingState, coveredUntil, kosovoToday, markPaid, openInvoiceOf, payTo, runBilling, staffCount, staffLimit, workspacePlan } from '../billing.ts'
import type { PlatformInvoice } from '../billing.ts'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v) && !isNaN(Date.parse(v))

const outInvoice = (i: PlatformInvoice) => ({ ...i, buyer: JSON.parse(i.buyer_json) as { name: string; address: string; nui: string; email: string }, buyer_json: undefined })

/** The Owner's view: state, price, dates, the invoice to pay, where to pay it. */
export function subscriptionOf(workspaceId: string, today = kosovoToday()) {
  const p = workspacePlan(workspaceId)
  if (!p) return null
  const s = billingState(p, today)
  const open = openInvoiceOf(workspaceId)
  return {
    ...s,
    price: p.plan_price,
    trialEndsOn: p.trial_ends_on,
    paidUntil: p.paid_until,
    coveredUntil: p.plan_price > 0 ? coveredUntil(p) : null,
    staff: staffCount(workspaceId),
    staffLimit: staffLimit(workspaceId),
    openInvoice: open ? outInvoice(open) : null,
    payTo: payTo(),
  }
}

export default async function billingRoutes(app: FastifyInstance) {
  // ── GET /ops/clients ── every workspace with its plan and how busy it is
  app.get('/ops/clients', { preHandler: requireOperator }, async (req) => {
    const today = kosovoToday()
    runBilling(today, req.log)
    const rows = db.prepare<[], {
      id: string; name: string; created_at: string; plan_price: number; trial_ends_on: string | null; paid_until: string | null
      staff_limit: number | null; billing_note: string | null; owner_email: string | null; owner_name: string | null
      staff: number; shops: number; orders30: number; last_order: string | null
    }>(`
      SELECT w.id, w.name, w.created_at, w.plan_price, w.trial_ends_on, w.paid_until, w.staff_limit, w.billing_note,
             u.email AS owner_email, u.name AS owner_name,
             (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id AND m.member_type = 'employee' AND m.status != 'disabled') AS staff,
             (SELECT COUNT(*) FROM businesses b WHERE b.workspace_id = w.id AND b.deleted_at IS NULL) AS shops,
             (SELECT COUNT(*) FROM orders o WHERE o.workspace_id = w.id AND o.placed_at >= datetime('now', '-30 days')) AS orders30,
             (SELECT MAX(o.placed_at) FROM orders o WHERE o.workspace_id = w.id) AS last_order
      FROM workspaces w LEFT JOIN users u ON u.id = w.owner_user_id
      ORDER BY w.name COLLATE NOCASE
    `).all()
    return {
      today,
      payTo: payTo(),
      clients: rows.map((r) => {
        const plan = { plan_price: r.plan_price, trial_ends_on: r.trial_ends_on, paid_until: r.paid_until, created_on: r.created_at.slice(0, 10) }
        const open = openInvoiceOf(r.id)
        return { ...r, ...billingState(plan, today), coveredUntil: r.plan_price > 0 ? coveredUntil(plan) : null, openInvoice: open ? outInvoice(open) : null }
      }),
    }
  })

  // ── PATCH /ops/clients/:id ── price, trial end, paid until, staff limit, a note
  app.patch<{ Params: { id: string }; Body: { price?: unknown; trialEndsOn?: unknown; paidUntil?: unknown; staffLimit?: unknown; note?: unknown } }>('/ops/clients/:id', { preHandler: requireOperator }, async (req) => {
    const w = db.prepare<[string], { id: string; name: string; trial_ends_on: string | null; paid_until: string | null }>('SELECT id, name, trial_ends_on, paid_until FROM workspaces WHERE id = ?').get(req.params.id)
    if (!w) throw notFound('workspace not found')
    const b = req.body ?? {}
    const sets: string[] = []
    const vals: unknown[] = []
    if (b.price !== undefined) {
      const price = Number(b.price)
      if (!Number.isFinite(price) || price < 0 || price > 100000) throw badRequest('price must be an amount from 0')
      sets.push('plan_price = ?'); vals.push(money(price))
    }
    for (const [key, col] of [['trialEndsOn', 'trial_ends_on'], ['paidUntil', 'paid_until']] as const) {
      if (b[key] === undefined) continue
      if (b[key] !== null && b[key] !== '' && !isDay(b[key])) throw badRequest(`${key} must be a date (YYYY-MM-DD)`)
      sets.push(`${col} = ?`); vals.push(b[key] || null)
    }
    // A first price with no trial and nothing paid starts today: the first invoice is due tomorrow,
    // not for the months since the company signed up.
    if (Number(b.price) > 0 && b.trialEndsOn === undefined && b.paidUntil === undefined && !w.trial_ends_on && !w.paid_until) {
      sets.push('trial_ends_on = ?'); vals.push(kosovoToday())
    }
    // Lowering it below today's staff switches nobody off; it only stops new logins (assertStaffRoom).
    if (b.staffLimit !== undefined) {
      const limit = b.staffLimit === null || b.staffLimit === '' ? null : Number(b.staffLimit)
      if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 10000)) throw badRequest('staffLimit must be a whole number from 1, or empty for no limit')
      sets.push('staff_limit = ?'); vals.push(limit)
    }
    if (b.note !== undefined) { sets.push('billing_note = ?'); vals.push(String(b.note || '').slice(0, 500) || null) }
    if (!sets.length) throw badRequest('nothing to change')
    db.prepare(`UPDATE workspaces SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...vals, nowIso(), w.id)
    runBilling(kosovoToday(), req.log)
    return { subscription: subscriptionOf(w.id) }
  })

  // ── GET /ops/invoices ── every subscription invoice (?workspaceId=)
  app.get<{ Querystring: { workspaceId?: string } }>('/ops/invoices', { preHandler: requireOperator }, async (req) => {
    const rows = req.query.workspaceId
      ? db.prepare<[string], PlatformInvoice>('SELECT * FROM platform_invoices WHERE workspace_id = ? ORDER BY issued_on DESC, number DESC').all(req.query.workspaceId)
      : db.prepare<[], PlatformInvoice>('SELECT * FROM platform_invoices ORDER BY issued_on DESC, number DESC LIMIT 500').all()
    return { invoices: rows.map(outInvoice) }
  })

  // ── POST /ops/invoices/:id/paid ── the bank transfer arrived
  app.post<{ Params: { id: string }; Body: { paidOn?: unknown } }>('/ops/invoices/:id/paid', { preHandler: requireOperator }, async (req) => {
    const paidOn = req.body?.paidOn ?? kosovoToday()
    if (!isDay(paidOn)) throw badRequest('paidOn must be a date (YYYY-MM-DD)')
    const r = markPaid(req.params.id, paidOn)
    if (!r) throw notFound('invoice not found')
    if (!r.changed) throw conflict('NOT_OPEN', `this invoice is already ${r.invoice.status}`)
    logActivity({ workspaceId: r.invoice.workspace_id, name: 'Magazin' }, { kind: 'billing.paid', message: `Magazin invoice ${r.invoice.number} paid`, severity: 'ok' })
    runBilling(kosovoToday(), req.log)
    return { invoice: outInvoice(r.invoice), subscription: subscriptionOf(r.invoice.workspace_id) }
  })

  // ── POST /ops/invoices/:id/void ── issued by mistake (a reason is required); never deleted
  app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/ops/invoices/:id/void', { preHandler: requireOperator }, async (req) => {
    const reason = String(req.body?.reason || '').trim()
    if (!reason) throw badRequest('a reason is required')
    const inv = db.prepare<[string], PlatformInvoice>('SELECT * FROM platform_invoices WHERE id = ?').get(req.params.id)
    if (!inv) throw notFound('invoice not found')
    if (inv.status !== 'open') throw conflict('NOT_OPEN', `this invoice is already ${inv.status}`)
    db.prepare("UPDATE platform_invoices SET status = 'void', void_reason = ? WHERE id = ?").run(reason.slice(0, 300), inv.id)
    return { invoice: outInvoice(db.prepare<[string], PlatformInvoice>('SELECT * FROM platform_invoices WHERE id = ?').get(inv.id)!) }
  })

  // ── GET /billing ── the Owner's subscription and invoices
  app.get('/billing', { preHandler: requireAuth }, async (req) => {
    if (req.auth.memberType !== 'owner') throw forbidden('only the owner sees the subscription')
    const invoices = db.prepare<[string], PlatformInvoice>("SELECT * FROM platform_invoices WHERE workspace_id = ? AND status != 'void' ORDER BY issued_on DESC, number DESC").all(req.auth.workspaceId)
    return { subscription: subscriptionOf(req.auth.workspaceId), invoices: invoices.map(outInvoice) }
  })
}
