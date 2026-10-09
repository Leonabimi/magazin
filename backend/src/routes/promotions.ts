// routes/promotions.ts — volume discounts the supplier runs ("10+ cases of
// Peja → 8% off", for some tiers, between two dates). Staff with ord.discount
// manage them; every signed-in person can list the ones that apply to them, so
// a shop's catalog shows the deals and its cart the savings. Orders are priced
// with them in insertOrder() (routes/orders.ts) through promotions.ts.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { IdParams, JsonBody, Row } from '../types.ts'
import { db } from '../db.ts'
import { uid, badRequest, notFound } from '../util.ts'
import { requireAuth, requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'
import { promotionPush } from '../push.ts'
import { countryOf } from '../countries.ts'
import { localToday } from '../delivery.ts'
import { promosFor, type Promo } from '../promotions.ts'

const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum']
const DATE = /^\d{4}-\d{2}-\d{2}$/

const shape = (r: Row): Promo & { productName: string | null } => ({
  id: r.id, name: r.name, productId: r.product_id || null, productName: r.product_name || null, category: r.category || null,
  minQty: r.min_qty, discountPct: r.discount_pct, tiers: r.tiers ? String(r.tiers).split(',').filter(Boolean) : [],
  startsOn: r.starts_on || null, endsOn: r.ends_on || null, active: !!r.active,
})
const SELECT = 'SELECT pr.*, p.name AS product_name FROM promotions pr LEFT JOIN products p ON p.id = pr.product_id'

/** Every active promotion of a workspace (dates and tiers are checked per line). */
export function activePromos(workspaceId: string): Promo[] {
  return db.prepare(`${SELECT} WHERE pr.workspace_id = ? AND pr.active = 1`).all(workspaceId).map(shape)
}

/** Validates a create/update body into column values. */
function columns(b: JsonBody, workspaceId: string, partial: boolean) {
  const set: Record<string, unknown> = {}
  if (!partial || b.name !== undefined) {
    const name = String(b.name ?? '').trim()
    if (!name) throw badRequest('give the promotion a name')
    set.name = name.slice(0, 80)
  }
  if (!partial || b.productId !== undefined || b.category !== undefined) {
    const productId = b.productId ? String(b.productId) : null
    if (productId && !db.prepare('SELECT 1 FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(productId, workspaceId)) throw badRequest('unknown product')
    set.product_id = productId
    set.category = productId ? null : (String(b.category ?? '').trim() || null)
  }
  if (!partial || b.minQty !== undefined) {
    const n = Math.round(Number(b.minQty))
    if (!Number.isFinite(n) || n < 1 || n > 100000) throw badRequest('minimum quantity must be 1 or more')
    set.min_qty = n
  }
  if (!partial || b.discountPct !== undefined) {
    const pct = Number(b.discountPct)
    if (!Number.isFinite(pct) || pct <= 0 || pct > 90) throw badRequest('the discount must be between 0 and 90%')
    set.discount_pct = Math.round(pct * 100) / 100
  }
  if (!partial || b.tiers !== undefined) {
    const tiers = Array.isArray(b.tiers) ? b.tiers.map(String) : []
    if (tiers.some((x: string) => !TIERS.includes(x))) throw badRequest(`tiers must be some of ${TIERS.join(', ')}`)
    set.tiers = [...new Set(tiers)].join(',')
  }
  for (const [key, col] of [['startsOn', 'starts_on'], ['endsOn', 'ends_on']] as const) {
    if (!partial || b[key] !== undefined) {
      const d = b[key] ? String(b[key]) : null
      if (d && !DATE.test(d)) throw badRequest(`${key} must be YYYY-MM-DD`)
      set[col] = d
    }
  }
  if (set.starts_on && set.ends_on && String(set.ends_on) < String(set.starts_on)) throw badRequest('the end date is before the start date')
  if (b.active !== undefined) set.active = b.active ? 1 : 0
  return set
}

function load(req: FastifyRequest<{ Params: IdParams }>) {
  const r = db.prepare(`${SELECT} WHERE pr.id = ? AND pr.workspace_id = ?`).get(req.params.id, req.auth.workspaceId)
  if (!r) throw notFound('promotion not found')
  return r
}

export default async function promotionRoutes(app: FastifyInstance) {
  // Staff see every promotion; a shop sees only those that apply to it today.
  app.get('/promotions', { preHandler: requireAuth }, async (req) => {
    const all = db.prepare(`${SELECT} WHERE pr.workspace_id = ? ORDER BY pr.active DESC, pr.created_at DESC`).all(req.auth.workspaceId).map(shape)
    if (req.auth.memberType !== 'client_user') return { promotions: all }
    const tier = (db.prepare('SELECT tier FROM businesses WHERE id = ?').get(req.auth.businessId) as { tier?: string } | undefined)?.tier ?? null
    const today = localToday(new Date(), countryOf(req.auth.workspaceId).timeZone)
    // Each promotion checked against its own target: active, in its dates, for this tier.
    const mine = all.filter((p) => promosFor([p], { productId: p.productId ?? '', category: p.category }, { tier, date: today }).length > 0)
    return { promotions: mine }
  })

  app.post<{ Body: JsonBody }>('/promotions', { preHandler: requirePerm('ord.discount') }, async (req) => {
    const set = columns(req.body ?? {}, req.auth.workspaceId, false)
    const id = uid()
    const cols = Object.keys(set)
    db.prepare(`INSERT INTO promotions (id, workspace_id, ${cols.join(', ')}) VALUES (@id, @workspace_id, ${cols.map((c) => '@' + c).join(', ')})`)
      .run({ ...set, id, workspace_id: req.auth.workspaceId })
    promotionPush(req.auth.workspaceId)
    logActivity(req.auth, { kind: 'promotion.created', message: `Promotion "${set.name}" created — ${set.discount_pct}% off from ${set.min_qty}`, ref: { type: 'promotion', id } })
    return { promotion: shape(db.prepare(`${SELECT} WHERE pr.id = ?`).get(id)!) }
  })

  app.patch<{ Params: IdParams; Body: JsonBody }>('/promotions/:id', { preHandler: requirePerm('ord.discount') }, async (req) => {
    const r = load(req)
    const set = columns(req.body ?? {}, req.auth.workspaceId, true)
    const cols = Object.keys(set)
    if (cols.length) {
      db.prepare(`UPDATE promotions SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`).run({ ...set, id: r.id })
      promotionPush(req.auth.workspaceId)   // a paused one resumed, or its dates now include today
      logActivity(req.auth, { kind: 'promotion.updated', message: `Promotion "${r.name}" ${set.active === 0 ? 'paused' : set.active === 1 ? 'resumed' : 'changed'}`, ref: { type: 'promotion', id: r.id } })
    }
    return { promotion: shape(db.prepare(`${SELECT} WHERE pr.id = ?`).get(r.id)!) }
  })

  app.delete<{ Params: IdParams }>('/promotions/:id', { preHandler: requirePerm('ord.discount') }, async (req) => {
    const r = load(req)
    db.prepare('DELETE FROM promotions WHERE id = ?').run(r.id)
    logActivity(req.auth, { kind: 'promotion.deleted', message: `Promotion "${r.name}" removed`, ref: { type: 'promotion', id: r.id } })
    return { ok: true }
  })
}
