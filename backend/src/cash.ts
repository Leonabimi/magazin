// cash.ts — the cash drivers take at the door, day by day.
//
// A delivery with cash records a cash payment with its order and day
// (payments.order_id, received_on; payments.ts). The driver sees the day's
// total and presses Hand over (declared); Finance counts the money and
// confirms it (counted). What the payments add up to then is `expected`, and
// counted − expected is the difference: a shortfall is recorded and reported,
// nothing else changes (no debt on the driver). Cash taken for that day after
// the count shows as `late`.
import type { Actor, Row } from './types.ts'
import { db } from './db.ts'
import { badRequest, conflict, money, notFound, uid, unprocessable } from './util.ts'
import { logActivity } from './events.ts'

export interface CashPayment { id: string; order_code: string | null; business_name: string; amount: number; at: string }
export interface CashDay {
  driverId: string
  driverName: string
  day: string
  /** The day's door cash as it stands now. */
  total: number
  declared: number | null
  declaredAt: string | null
  /** What it added up to when Finance counted (null until then). */
  expected: number | null
  counted: number | null
  difference: number | null
  note: string | null
  confirmedAt: string | null
  confirmedBy: string | null
  /** Taken for this day after the count. */
  late: number
}

// An undone payment (payments.ts → undoPayment) was never taken.
const DOOR = "p.workspace_id = ? AND p.method = 'cash' AND p.order_id IS NOT NULL AND p.undone_at IS NULL"
// What the driver really took: the payment less any correction of cash typed by
// mistake (shop-credit.ts → correctOverpaid; those rows are negative).
const NET = "(p.amount + (SELECT TOTAL(c.amount) FROM shop_credits c WHERE c.payment_id = p.id AND c.kind = 'correction'))"

/** One driver's door cash on one day. */
export function cashPayments(workspaceId: string, driverId: string, day: string): CashPayment[] {
  return db.prepare(`
    SELECT p.id, o.code AS order_code, b.name AS business_name, ROUND(${NET}, 2) AS amount, p.created_at AS at
    FROM payments p JOIN businesses b ON b.id = p.business_id LEFT JOIN orders o ON o.id = p.order_id
    WHERE ${DOOR} AND p.recorded_by = ? AND p.received_on = ? AND ${NET} > 0.004 ORDER BY p.created_at
  `).all(workspaceId, driverId, day) as CashPayment[]
}

/** Every driver-day with door cash or a handover, newest first; one day or a period. */
export function cashDays(workspaceId: string, from: string, to: string, driverId?: string): CashDay[] {
  const totals = db.prepare(`
    SELECT p.recorded_by AS driver, p.received_on AS day, SUM(${NET}) AS total
    FROM payments p WHERE ${DOOR} AND p.received_on BETWEEN ? AND ? ${driverId ? 'AND p.recorded_by = ?' : ''}
    GROUP BY p.recorded_by, p.received_on HAVING SUM(${NET}) > 0.004
  `).all(...[workspaceId, from, to, ...(driverId ? [driverId] : [])]) as Row[]
  const handovers = db.prepare(`
    SELECT h.*, uc.name AS confirmed_name FROM cash_handovers h LEFT JOIN users uc ON uc.id = h.confirmed_by
    WHERE h.workspace_id = ? AND h.day BETWEEN ? AND ? ${driverId ? 'AND h.driver_user_id = ?' : ''}
  `).all(...[workspaceId, from, to, ...(driverId ? [driverId] : [])]) as Row[]
  const key = (d: string, day: string) => `${d}|${day}`
  const keys = new Map<string, { driver: string; day: string }>()
  for (const r of totals) keys.set(key(r.driver, r.day), { driver: r.driver, day: r.day })
  for (const h of handovers) keys.set(key(h.driver_user_id, h.day), { driver: h.driver_user_id, day: h.day })
  const name = db.prepare<[string], { name: string }>('SELECT name FROM users WHERE id = ?')
  return [...keys.values()].map(({ driver, day }) => {
    const total = money(totals.find((r) => r.driver === driver && r.day === day)?.total ?? 0)
    const h = handovers.find((x) => x.driver_user_id === driver && x.day === day)
    return {
      driverId: driver, driverName: name.get(driver)?.name ?? '—', day, total,
      declared: h?.declared ?? null, declaredAt: h?.declared_at ?? null,
      expected: h?.expected ?? null, counted: h?.counted ?? null, difference: h?.difference ?? null, note: h?.note ?? null,
      confirmedAt: h?.confirmed_at ?? null, confirmedBy: h?.confirmed_name ?? null,
      late: h?.confirmed_at ? Math.max(0, money(total - (h.expected ?? 0))) : 0,
    }
  }).sort((a, b) => b.day.localeCompare(a.day) || a.driverName.localeCompare(b.driverName))
}

const handover = (workspaceId: string, driverId: string, day: string) =>
  db.prepare('SELECT * FROM cash_handovers WHERE workspace_id = ? AND driver_user_id = ? AND day = ?').get(workspaceId, driverId, day) as Row | undefined

/** The driver hands the day's cash over: records what their phone showed. */
export function declareCash(auth: Actor, day: string) {
  const total = money(cashPayments(auth.workspaceId, auth.userId!, day).reduce((s, p) => s + p.amount, 0))
  if (!(total > 0)) throw unprocessable('NOTHING_TO_HAND_OVER', 'no cash was taken that day')
  const h = handover(auth.workspaceId, auth.userId!, day)
  if (h?.confirmed_at) throw conflict('ALREADY_CONFIRMED', 'Finance already counted this day')
  if (h) db.prepare("UPDATE cash_handovers SET declared = ?, declared_at = datetime('now') WHERE id = ?").run(total, h.id)
  else db.prepare("INSERT INTO cash_handovers (id, workspace_id, driver_user_id, day, declared, declared_at) VALUES (?, ?, ?, ?, ?, datetime('now'))")
    .run(uid(), auth.workspaceId, auth.userId, day, total)
  logActivity(auth, { kind: 'cash.handed', message: `Cash handed over for ${day}: €${total.toFixed(2)}`, ref: null })
}

/** Finance counted a driver's cash for a day. Call inside tx(). */
export function confirmCash(auth: Actor, driverId: string, day: string, rawCounted: unknown, rawNote: unknown) {
  const driver = db.prepare(`
    SELECT u.id, u.name FROM workspace_members wm JOIN users u ON u.id = wm.user_id
    WHERE wm.workspace_id = ? AND wm.user_id = ? AND wm.member_type != 'client_user'
  `).get(auth.workspaceId, driverId) as Row | undefined
  if (!driver) throw notFound('driver not found')
  const counted = money(Number(rawCounted))
  if (rawCounted === '' || rawCounted == null || !Number.isFinite(counted) || counted < 0) throw badRequest('enter the amount counted')
  const expected = money(cashPayments(auth.workspaceId, driverId, day).reduce((s, p) => s + p.amount, 0))
  const h = handover(auth.workspaceId, driverId, day)
  if (h?.confirmed_at) throw conflict('ALREADY_CONFIRMED', 'this day was already counted')
  if (!(expected > 0) && !h) throw unprocessable('NOTHING_TO_COUNT', 'no cash was taken that day')
  const difference = money(counted - expected)
  const note = String(rawNote ?? '').trim().slice(0, 200) || null
  if (h) {
    db.prepare("UPDATE cash_handovers SET expected = ?, counted = ?, difference = ?, note = ?, confirmed_by = ?, confirmed_at = datetime('now') WHERE id = ?")
      .run(expected, counted, difference, note, auth.userId || null, h.id)
  } else {
    db.prepare(`INSERT INTO cash_handovers (id, workspace_id, driver_user_id, day, expected, counted, difference, note, confirmed_by, confirmed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`).run(uid(), auth.workspaceId, driverId, day, expected, counted, difference, note, auth.userId || null)
  }
  logActivity(auth, {
    kind: 'cash.confirmed', severity: difference < 0 ? 'warning' : 'ok',
    message: difference < 0
      ? `Cash from ${driver.name} for ${day} counted: €${counted.toFixed(2)} of €${expected.toFixed(2)} — €${(-difference).toFixed(2)} short`
      : `Cash from ${driver.name} for ${day} counted: €${counted.toFixed(2)} of €${expected.toFixed(2)}`,
    ref: null,
  })
}
