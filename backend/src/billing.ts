// billing.ts — what each distributor pays for Magazin, and what happens when
// it doesn't: a monthly invoice by bank transfer (Stripe doesn't serve Kosovo),
// a reminder 7 days before it is due, read-only 14 days after. Data is never
// deleted for a late payment.
//
// Per workspace (set by the operator on Platform → Clients, routes/ops.ts):
//   plan_price     monthly price in EUR, VAT included; 0 = free, never invoiced or locked
//   trial_ends_on  last day of the free trial
//   paid_until     last day already paid for
//   staff_limit    staff logins the plan allows (Start 10, Biznes 30); NULL = no limit
// The paid period ends on whichever of the two is later ("covered until"). An
// invoice for the next month is issued 7 days before that and is due the day
// after it. platform_invoices keeps every invoice; they are the operator's
// records, so deleting a workspace leaves them (with the buyer frozen).
import { db, tx } from './db.ts'
import { uid, nowIso, money, addDays, nextSeq, conflict } from './util.ts'
import { localToday } from './delivery.ts'
import { buttonMail, mailEnabled, publicUrl, sendMail } from './mail.ts'

export const REMIND_DAYS = 7
export const LOCK_AFTER_DAYS = 14
const TZ = 'Europe/Belgrade'

export type BillingState = 'free' | 'trial' | 'active' | 'due_soon' | 'overdue' | 'locked'

export interface Plan { plan_price: number; trial_ends_on: string | null; paid_until: string | null; created_on: string }

export interface PlatformInvoice {
  id: string; number: string; workspace_id: string; buyer_json: string; period_from: string; period_to: string
  amount: number; vat_rate: number; issued_on: string; due_on: string; status: 'open' | 'paid' | 'void'
  paid_on: string | null; void_reason: string | null; reminded_on: string | null; created_at: string
}

/** The last day already covered (trial or paid); before a first trial or payment, the day it was signed up. */
export function coveredUntil(p: Plan): string {
  const days = [p.trial_ends_on, p.paid_until].filter((d): d is string => !!d)
  return days.length ? days.sort().at(-1)! : addDays(p.created_on, -1)
}

/** The last day of a month that starts on `from`: the day before the same day next
 *  month (2026-11-01 → 2026-11-30, 2026-11-15 → 2026-12-14), or the end of next
 *  month when it is shorter (2026-01-31 → 2026-02-28), so the next one starts on the 1st. */
export function monthEnd(from: string): string {
  const [y, m, d] = from.split('-').map(Number)
  const lastOfNext = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  if (d > lastOfNext) return new Date(Date.UTC(y, m, lastOfNext)).toISOString().slice(0, 10)
  return addDays(new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10), -1)
}

/** Where a workspace stands on `today` (the Kosovo day). */
export function billingState(p: Plan, today: string): { state: BillingState; dueOn: string | null; lockOn: string | null } {
  if (!(p.plan_price > 0)) return { state: 'free', dueOn: null, lockOn: null }
  const covered = coveredUntil(p)
  const dueOn = addDays(covered, 1)
  const lockOn = addDays(dueOn, LOCK_AFTER_DAYS + 1)
  if (p.trial_ends_on && today <= p.trial_ends_on && (!p.paid_until || p.paid_until <= p.trial_ends_on)) {
    return { state: today >= addDays(dueOn, -REMIND_DAYS) ? 'due_soon' : 'trial', dueOn, lockOn }
  }
  if (today < addDays(dueOn, -REMIND_DAYS)) return { state: 'active', dueOn, lockOn }
  if (today <= covered) return { state: 'due_soon', dueOn, lockOn }
  if (today < lockOn) return { state: 'overdue', dueOn, lockOn }
  return { state: 'locked', dueOn, lockOn }
}

export const kosovoToday = (now = new Date()) => localToday(now, TZ)

// ── Database side ─────────────────────────────────────────────────────

interface WsPlanRow extends Plan { id: string; name: string; address: string | null; vat_id: string | null; email: string | null; owner_email: string | null; deletion_requested_at: string | null }
const planRows = db.prepare<[], WsPlanRow>(`
  SELECT w.id, w.name, w.address, w.vat_id, w.email, w.plan_price, w.trial_ends_on, w.paid_until, w.deletion_requested_at,
         substr(w.created_at, 1, 10) AS created_on, u.email AS owner_email
  FROM workspaces w LEFT JOIN users u ON u.id = w.owner_user_id
`)
const planOf = db.prepare<[string], WsPlanRow>(`
  SELECT w.id, w.name, w.address, w.vat_id, w.email, w.plan_price, w.trial_ends_on, w.paid_until, w.deletion_requested_at,
         substr(w.created_at, 1, 10) AS created_on, u.email AS owner_email
  FROM workspaces w LEFT JOIN users u ON u.id = w.owner_user_id WHERE w.id = ?
`)

export const workspacePlan = (workspaceId: string) => planOf.get(workspaceId)

/** Is this workspace read-only for an unpaid invoice? */
export function isLocked(workspaceId: string, today = kosovoToday()): boolean {
  const p = planOf.get(workspaceId)
  return !!p && billingState(p, today).state === 'locked'
}

/** Staff logins that count for the plan: active or invited staff. Not the Owner, not shop logins, not disabled ones. */
export function staffCount(workspaceId: string): number {
  return db.prepare<[string], { c: number }>("SELECT COUNT(*) c FROM workspace_members WHERE workspace_id = ? AND member_type = 'employee' AND status != 'disabled'").get(workspaceId)!.c
}
export const staffLimit = (workspaceId: string): number | null =>
  db.prepare<[string], { staff_limit: number | null }>('SELECT staff_limit FROM workspaces WHERE id = ?').get(workspaceId)?.staff_limit ?? null

/** Refuses one more staff login when the plan is full (STAFF_LIMIT). A company already
 *  over its limit keeps every login it has; only new ones are refused. */
export function assertStaffRoom(workspaceId: string) {
  const limit = staffLimit(workspaceId)
  if (limit == null) return
  const staff = staffCount(workspaceId)
  if (staff >= limit) throw conflict('STAFF_LIMIT', `your plan allows ${limit} staff logins`, { limit, staff })
}

export const openInvoiceOf = (workspaceId: string) =>
  db.prepare<[string], PlatformInvoice>("SELECT * FROM platform_invoices WHERE workspace_id = ? AND status = 'open' ORDER BY due_on LIMIT 1").get(workspaceId)

/** The bank details printed on every invoice (server settings). */
export function payTo() {
  return {
    name: process.env.OPERATOR_NAME || '',
    address: process.env.OPERATOR_ADDRESS || '',
    nui: process.env.OPERATOR_NUI || '',
    email: process.env.OPERATOR_EMAIL || '',
    bank: process.env.OPERATOR_BANK || '',
    iban: process.env.OPERATOR_IBAN || '',
    vatRate: Number(process.env.OPERATOR_VAT_RATE || 0),
  }
}

/** Issues the next month's invoice when it is due within REMIND_DAYS and none is open. Inside tx(). */
function issueIfDue(w: WsPlanRow, today: string): PlatformInvoice | null {
  if (!(w.plan_price > 0)) return null
  // Waiting to be deleted (workspace-data.ts): no new month is billed.
  if (w.deletion_requested_at) return null
  const covered = coveredUntil(w)
  const from = addDays(covered, 1)
  if (today < addDays(from, -REMIND_DAYS)) return null
  if (openInvoiceOf(w.id)) return null
  // Never twice for the same month; a voided one is issued again, at today's price.
  if (db.prepare("SELECT 1 FROM platform_invoices WHERE workspace_id = ? AND period_from = ? AND status != 'void'").get(w.id, from)) return null
  const year = today.slice(0, 4)
  const number = `MZ-${year}-${String(nextSeq('platform', `billing-${year}`)).padStart(4, '0')}`
  const buyer = { name: w.name, address: w.address || '', nui: w.vat_id || '', email: w.owner_email || w.email || '' }
  const id = uid()
  db.prepare(`
    INSERT INTO platform_invoices (id, number, workspace_id, buyer_json, period_from, period_to, amount, vat_rate, issued_on, due_on, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')
  `).run(id, number, w.id, JSON.stringify(buyer), from, monthEnd(from), money(w.plan_price), payTo().vatRate, today, from)
  return db.prepare<[string], PlatformInvoice>('SELECT * FROM platform_invoices WHERE id = ?').get(id)!
}

const fmtEur = (n: number) => `€${n.toFixed(2)}`

function invoiceMail(to: string, inv: PlatformInvoice, kind: 'issued' | 'overdue') {
  const p = payTo()
  const bank = [p.iban && `IBAN ${p.iban}`, p.bank, p.name].filter(Boolean).join(' · ')
  const ref = `${inv.number}`
  return buttonMail(to, kind === 'issued'
    ? `Magazin: fatura ${inv.number} · invoice ${fmtEur(inv.amount)}`
    : `Magazin: fatura ${inv.number} është vonuar · is overdue`, publicUrl(), [
    kind === 'issued'
      ? { heading: `Fatura ${inv.number}`, body: `Abonimi Magazin për ${inv.period_from} – ${inv.period_to}: ${fmtEur(inv.amount)}, afati ${inv.due_on}. Paguani me transfer bankar: ${bank}. Shkruani ${ref} te përshkrimi.`, button: 'Shiko faturën' }
      : { heading: `Fatura ${inv.number} nuk është paguar`, body: `Afati ishte ${inv.due_on}. Nëse pagesa nuk regjistrohet brenda ${LOCK_AFTER_DAYS} ditëve nga afati, hapësira e punës kalon në vetëm lexim (të dhënat nuk fshihen). ${bank}. Nëse keni paguar, injorojeni këtë email.`, button: 'Shiko faturën' },
    kind === 'issued'
      ? { heading: `Invoice ${inv.number}`, body: `Magazin subscription for ${inv.period_from} – ${inv.period_to}: ${fmtEur(inv.amount)}, due ${inv.due_on}. Pay by bank transfer: ${bank}. Put ${ref} in the description.`, button: 'View the invoice' }
      : { heading: `Invoice ${inv.number} is unpaid`, body: `It was due on ${inv.due_on}. If no payment is recorded within ${LOCK_AFTER_DAYS} days of that date, the workspace becomes read-only (no data is deleted). ${bank}. If you have paid, ignore this email.`, button: 'View the invoice' },
  ], `${p.name}${p.email ? ` · ${p.email}` : ''}`)
}

/**
 * The daily billing pass (server.ts, every hour; also before the operator's
 * Clients page): issues invoices that are due within a week and emails the
 * owner, and emails once more on the first day an invoice is overdue.
 */
export function runBilling(today = kosovoToday(), log: { error: (o: object, msg: string) => void } = console) {
  const issued: PlatformInvoice[] = []
  for (const w of planRows.all()) {
    const inv = tx(() => issueIfDue(w, today))
    if (inv) {
      issued.push(inv)
      if (w.owner_email && mailEnabled()) void sendMail(invoiceMail(w.owner_email, inv, 'issued'), log)
    }
    const open = openInvoiceOf(w.id)
    if (open && today > open.due_on && !open.reminded_on) {
      db.prepare('UPDATE platform_invoices SET reminded_on = ? WHERE id = ?').run(today, open.id)
      if (w.owner_email && mailEnabled()) void sendMail(invoiceMail(w.owner_email, open, 'overdue'), log)
    }
  }
  return issued
}

/** Records the bank transfer: the invoice is paid and the workspace is covered to its period's end. */
export function markPaid(invoiceId: string, paidOn: string) {
  return tx(() => {
    const inv = db.prepare<[string], PlatformInvoice>('SELECT * FROM platform_invoices WHERE id = ?').get(invoiceId)
    if (!inv) return null
    if (inv.status !== 'open') return { invoice: inv, changed: false }
    db.prepare("UPDATE platform_invoices SET status = 'paid', paid_on = ? WHERE id = ?").run(paidOn, inv.id)
    db.prepare('UPDATE workspaces SET paid_until = MAX(COALESCE(paid_until, ?), ?), updated_at = ? WHERE id = ?')
      .run(inv.period_to, inv.period_to, nowIso(), inv.workspace_id)
    return { invoice: db.prepare<[string], PlatformInvoice>('SELECT * FROM platform_invoices WHERE id = ?').get(inv.id)!, changed: true }
  })
}

let timer: ReturnType<typeof setInterval> | null = null
export function scheduleBilling(log: (m: string) => void) {
  const run = () => {
    try { const n = runBilling().length; if (n) log(`billing: ${n} invoice(s) issued`) } catch (err) { log(`billing failed: ${String(err)}`) }
  }
  run()
  timer ??= setInterval(run, 60 * 60 * 1000)
  timer.unref?.()
}

/** What /me says about the subscription: nothing while free; the state and dates
 *  for everyone in the workspace (the app shows read-only); the invoice to the Owner. */
export function billingNotice(workspaceId: string, owner: boolean) {
  const p = planOf.get(workspaceId)
  if (!p) return null
  const s = billingState(p, kosovoToday())
  if (s.state === 'free') return null
  const open = owner ? openInvoiceOf(workspaceId) : undefined
  return { ...s, invoice: open ? { id: open.id, number: open.number, amount: open.amount, dueOn: open.due_on } : undefined }
}
