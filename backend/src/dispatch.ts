// dispatch.ts — who drives a picked order: the driver of the shop's zone, else the least busy.
//
// A driver's zones are shop cities, set by the Owner in Team (workspace_members.zones,
// a JSON list). When the warehouse marks an order picked (routes/orders.ts /pick),
// autoAssignDriver gives it to an active driver whose zones include the shop's city.
// With no driver for that city, every active driver may take it. Among them, the one
// with the fewest open deliveries (stage "delivery") wins; a tie goes by name. With
// no active driver at all, the order waits for the Owner in Dispatch.
import { db } from './db.ts'
import { orderEvent, logActivity } from './events.ts'
import type { Auth, Row } from './types.ts'

/** "Fushë Kosovë", "fushe kosove " and "FUSHË KOSOVË" are the same zone. */
export const zoneKey = (city: unknown) =>
  String(city ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ')

/** A member's zones as stored: a JSON list of city names, or nothing. */
export function parseZones(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return []
  try {
    const v: unknown = JSON.parse(raw)
    return Array.isArray(v) ? v.filter((z): z is string => typeof z === 'string' && !!z.trim()) : []
  } catch { return [] }
}

/** What a client sent as zones: trimmed, distinct by zoneKey, at most 50 of 80 characters. */
export function cleanZones(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const z of list) {
    const name = String(z ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
    const k = zoneKey(name)
    if (!k || seen.has(k)) continue
    seen.add(k); out.push(name)
    if (out.length >= 50) break
  }
  return out
}

interface Candidate { user_id: string; name: string; zones: string | null; open: number }

/** The driver this order goes to, and why ("zone" or "least_busy"), or null with no active driver. */
export function pickDriver(workspaceId: string, city: string): { userId: string; name: string; reason: 'zone' | 'least_busy' } | null {
  const drivers = db.prepare(`
    SELECT wm.user_id, u.name, wm.zones,
           (SELECT COUNT(*) FROM orders o WHERE o.workspace_id = wm.workspace_id AND o.driver_user_id = wm.user_id AND o.stage = 'delivery') AS open
    FROM workspace_members wm JOIN users u ON u.id = wm.user_id
    WHERE wm.workspace_id = ? AND wm.member_type = 'employee' AND wm.role_key = 'driver' AND wm.status = 'active'
  `).all(workspaceId) as unknown as Candidate[]
  if (!drivers.length) return null
  const key = zoneKey(city)
  const inZone = key ? drivers.filter((d) => parseZones(d.zones).some((z) => zoneKey(z) === key)) : []
  const pool = inZone.length ? inZone : drivers
  const best = pool.slice().sort((a, b) => a.open - b.open || a.name.localeCompare(b.name))[0]!
  return { userId: best.user_id, name: best.name, reason: inZone.length ? 'zone' : 'least_busy' }
}

/** Give a just-picked order its driver. Runs inside the caller's tx. */
export function autoAssignDriver(auth: Auth, order: Row) {
  const city = (db.prepare('SELECT city FROM businesses WHERE id = ?').get(order.business_id)?.city as string | undefined) ?? ''
  const drv = pickDriver(auth.workspaceId, city)
  if (!drv) return null
  db.prepare('UPDATE orders SET driver_user_id = ? WHERE id = ?').run(drv.userId, order.id)
  orderEvent(order.id, auth, { kind: 'driver_assigned', payload: { driver: drv.name, auto: true, reason: drv.reason } })
  logActivity(auth, {
    kind: 'order.dispatched',
    message: drv.reason === 'zone'
      ? `Order ${order.code} assigned to ${drv.name} (drives ${city})`
      : `Order ${order.code} assigned to ${drv.name} (fewest deliveries)`,
    ref: { type: 'order', id: order.id, code: order.code },
  })
  return drv
}
