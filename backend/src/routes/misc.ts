// routes/misc.ts — activity feed, dispatch board, roles catalog, analytics.
import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { PageQuery } from '../types.ts'
import { db } from '../db.ts'
import { requireAuth, requirePerm, requireStaff } from '../auth.ts'
import { rolesCatalog, PERMISSIONS, type Perm } from '../permissions.ts'
import { money } from '../util.ts'
import { dsoDays } from './invoices.ts'

const iso = (s: string | null | undefined) => (s ? String(s).replace(' ', 'T') + 'Z' : s)

// Activity areas (the part of `kind` before the dot) that staff without the
// audit log may see, and the permission each needs.
const ACTIVITY_AREAS: [string, Perm][] = [
  ['order', 'ord.view'], ['standing', 'ord.view'],
  ['product', 'inv.view'], ['stock', 'inv.view'], ['return', 'inv.view'],
  ['empties', 'log.view'],
]

// Version stamps for GET /pulse. activity_log and order_events are append-only,
// so their counts move on every write; products/businesses carry updated_at and
// invoices change through amount_paid/amount_credited/status. A shop's credit
// (shop_credits) is append-only too; staff see it move through the activity log.
const staffPulse = db.prepare<[string, string, string, string, string], Record<string, unknown>>(`
  SELECT
    (SELECT COUNT(*) FROM activity_log WHERE workspace_id = ?) AS a,
    (SELECT COUNT(*) FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.workspace_id = ?) AS e,
    (SELECT MAX(updated_at) || COUNT(*) FROM products WHERE workspace_id = ?) AS p,
    (SELECT MAX(updated_at) || COUNT(*) FROM businesses WHERE workspace_id = ?) AS b,
    (SELECT COUNT(*) || ':' || TOTAL(amount_paid) || ':' || TOTAL(amount_credited) || ':' || SUM(status = 'paid') || ':' || SUM(status = 'void') FROM invoices WHERE workspace_id = ?) AS i
`)
const clientPulse = db.prepare<[string, string, string, string, string, string, string, string], Record<string, unknown>>(`
  SELECT
    (SELECT COUNT(*) FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.workspace_id = ? AND o.business_id = ?) AS e,
    (SELECT MAX(updated_at) || COUNT(*) FROM products WHERE workspace_id = ?) AS p,
    (SELECT updated_at FROM businesses WHERE id = ?) AS b,
    (SELECT COUNT(*) || ':' || TOTAL(amount_paid) || ':' || TOTAL(amount_credited) || ':' || SUM(status = 'paid') || ':' || SUM(status = 'void') FROM invoices WHERE workspace_id = ? AND business_id = ?) AS i,
    (SELECT COUNT(*) FROM shop_credits WHERE workspace_id = ? AND business_id = ?) AS c
`)

export default async function miscRoutes(app: FastifyInstance) {
  // ── GET /pulse ── a short version stamp of everything this person can see.
  // Open apps poll it (every ~30 s) and reload only when it changes, so a
  // screen left open all day still shows new orders.
  app.get('/pulse', { preHandler: requireAuth }, async (req) => {
    const ws = req.auth.workspaceId
    const row = req.auth.memberType === 'client_user'
      ? clientPulse.get(ws, req.auth.businessId!, ws, req.auth.businessId!, ws, req.auth.businessId!, ws, req.auth.businessId!)
      : staffPulse.get(ws, ws, ws, ws, ws)
    return { v: createHash('sha256').update(JSON.stringify(row)).digest('base64url').slice(0, 16) }
  })

  // ── GET /activity ── workspace-wide event stream (staff/owner only:
  // it names every client's orders, so client accounts must not see it).
  // The whole log is the audit log (adm.audit). Staff without it see only the
  // areas they work in: a driver gets order events, not payments, team
  // changes or company settings.
  app.get<{ Querystring: PageQuery }>('/activity', { preHandler: requireStaff }, async (req) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50))
    const { perms, memberType } = req.auth
    const areas = memberType === 'owner' || perms.has('adm.audit') ? null
      : ACTIVITY_AREAS.filter(([, perm]) => perms.has(perm)).map(([area]) => area)
    const only = areas ? ` AND substr(kind, 1, instr(kind, '.') - 1) IN (${areas.map(() => '?').join(', ') || 'NULL'})` : ''
    const rows = db.prepare(`
      SELECT id, actor_name, kind, severity, message, ref, at
      FROM activity_log WHERE workspace_id = ?${only}
      ORDER BY at DESC, rowid DESC LIMIT ?
    `).all(req.auth.workspaceId, ...(areas || []), limit)
    return {
      activity: rows.map((r) => ({
        id: r.id,
        message: r.message,
        kind: r.kind,
        severity: r.severity,
        actor_name: r.actor_name || 'System',
        ref: r.ref ? JSON.parse(r.ref) : null,
        at: iso(r.at),
      })),
    }
  })

  // ── GET /deliveries ── dispatch board (staff/owner only)
  app.get('/deliveries', { preHandler: requireStaff }, async (req) => {
    const rows = db.prepare(`
      SELECT o.id, o.code, o.stage, o.priority, o.total, o.placed_at, o.delivered_at,
             b.name AS business_name, b.city, b.color,
             u.id AS driver_user_id, u.name AS driver_name,
             d.signed_by_name, d.exception
      FROM orders o
      JOIN businesses b ON b.id = o.business_id
      LEFT JOIN users u ON u.id = o.driver_user_id
      LEFT JOIN deliveries d ON d.order_id = o.id
      WHERE o.workspace_id = ? AND o.stage IN ('delivery','delivered')
      ORDER BY o.placed_at DESC
    `).all(req.auth.workspaceId)
    return {
      deliveries: rows.map((r) => ({
        ...r,
        placed_at: iso(r.placed_at),
        delivered_at: iso(r.delivered_at),
        ready_to_dispatch: r.stage === 'delivery' && !r.driver_user_id,
        in_transit: r.stage === 'delivery' && !!r.driver_user_id,
      })),
    }
  })

  // ── GET /roles ── system role + permission catalog
  app.get('/roles', { preHandler: requireAuth }, async () => ({
    roles: rolesCatalog(),
    permissions: PERMISSIONS,
  }))

  // ── GET /analytics/dashboard ── workspace KPI bundle: the whole workspace's
  // revenue, margin and AR, so it needs fin.view (owner, manager, finance)
  app.get('/analytics/dashboard', { preHandler: requirePerm('fin.view') }, async (req) => {
    const ws = req.auth.workspaceId
    const g = (sql: string, ...p: unknown[]) => db.prepare(sql).get(ws, ...p)!
    const revenue = g("SELECT COALESCE(SUM(total),0) v FROM orders WHERE workspace_id = ? AND stage != 'cancelled'").v
    const orderCount = g("SELECT COUNT(*) v FROM orders WHERE workspace_id = ? AND stage != 'cancelled'").v
    const pending = g("SELECT COUNT(*) v FROM orders WHERE workspace_id = ? AND stage = 'pending'").v
    const delivered = g("SELECT COUNT(*) v FROM orders WHERE workspace_id = ? AND stage = 'delivered'").v
    const inFlight = g("SELECT COUNT(*) v FROM orders WHERE workspace_id = ? AND stage IN ('approved','picking','delivery')").v
    const businesses = g("SELECT COUNT(*) v FROM businesses WHERE workspace_id = ? AND deleted_at IS NULL").v
    const lowStock = g("SELECT COUNT(*) v FROM products WHERE workspace_id = ? AND deleted_at IS NULL AND par_level > 0 AND on_hand <= par_level").v
    const outstanding = g("SELECT COALESCE(SUM(total - amount_paid - amount_credited),0) v FROM invoices WHERE workspace_id = ? AND status IN ('open','draft')").v
    // Gross margin with VAT left out of both sides: sale prices (and line totals)
    // include VAT, cost prices don't. Each line comes out of the rate it was sold
    // at; a product without a cost counts at 60% of its net unit price. The app's
    // dashboard works it out the same way (src/prototype/margin.ts).
    const sales = db.prepare<[string], { net: number; cogs: number }>(`
      SELECT COALESCE(SUM(ol.line_total / (1 + ol.vat_rate / 100.0)), 0) AS net,
             COALESCE(SUM(ol.qty * COALESCE(NULLIF(p.cost_price, 0), ol.unit_price / (1 + ol.vat_rate / 100.0) * 0.6)), 0) AS cogs
      FROM order_lines ol JOIN orders o ON o.id = ol.order_id LEFT JOIN products p ON p.id = ol.product_id
      WHERE o.workspace_id = ? AND o.stage != 'cancelled'
    `).get(ws)!
    const margin = sales.net > 0 ? ((sales.net - sales.cogs) / sales.net) * 100 : 0
    // Delivered on or before the day it was promised, of the delivered orders that had one.
    const onTime = g(`SELECT COUNT(*) AS n, COALESCE(SUM(date(delivered_at) <= delivery_date), 0) AS v FROM orders
      WHERE workspace_id = ? AND stage = 'delivered' AND delivery_date IS NOT NULL AND delivered_at IS NOT NULL`)
    return {
      revenue: money(revenue),
      revenue_net: money(sales.net),
      orders: orderCount,
      pending,
      delivered,
      in_flight: inFlight,
      businesses,
      low_stock: lowStock,
      ar_outstanding: money(outstanding),
      gross_margin: Math.round(margin * 10) / 10,
      on_time_delivery: onTime.n ? Math.round((onTime.v / onTime.n) * 100) : null,
      dso: dsoDays(ws),
    }
  })
}
