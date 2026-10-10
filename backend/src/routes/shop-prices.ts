// routes/shop-prices.ts — prices agreed with one shop (shop-prices.ts).
//   GET    /shop-prices[?businessId=]   the rules: a shop its own; staff with ord.discount any shop's or
//                                       all, with ord.create one shop's (to price its order); others 403
//   POST   /shop-prices                 set one: { businessId, productId|null, kind, value, endsOn } (ord.discount)
//   DELETE /shop-prices/:id             remove one (ord.discount)
//   GET    /shop-prices/report?month=   per shop: its rules and the discount they gave that month (ord.discount)
// Orders are priced with them in insertOrder() and PATCH /orders/:id (routes/orders.ts).
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { IdParams, JsonBody, Row } from '../types.ts'
import { db } from '../db.ts'
import { badRequest, forbidden, money, notFound, uid } from '../util.ts'
import { authenticate, requirePerm } from '../auth.ts'
import { countryOf } from '../countries.ts'
import { localDayStartUtc } from '../delivery.ts'
import { logActivity } from '../events.ts'
import { periodOf } from '../sales-book.ts'
import type { ShopPrice } from '../shop-prices.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/

const SELECT = `
  SELECT sp.*, p.name AS product_name, p.sale_price AS list_price, b.name AS business_name
  FROM shop_prices sp JOIN businesses b ON b.id = sp.business_id LEFT JOIN products p ON p.id = sp.product_id`

const shape = (r: Row) => ({
  id: r.id, businessId: r.business_id, businessName: r.business_name,
  productId: r.product_id || null, productName: r.product_name || null, listPrice: r.list_price ?? null,
  kind: r.kind as ShopPrice['kind'], value: r.value, endsOn: r.ends_on || null,
})

/** One shop's price rules, for pricing its orders. */
export function shopPricesOf(workspaceId: string, businessId: string): ShopPrice[] {
  return db.prepare('SELECT id, product_id, kind, value, ends_on FROM shop_prices WHERE workspace_id = ? AND business_id = ?')
    .all(workspaceId, businessId)
    .map((r: Row) => ({ id: r.id, productId: r.product_id || null, kind: r.kind, value: r.value, endsOn: r.ends_on || null }))
}

/** "Birra Peja €16.20", "Whole catalog −3%": how the activity feed names a rule. */
const label = (product: string | null, kind: string, value: number) => `${product ?? 'Whole catalog'} ${kind === 'price' ? `€${value.toFixed(2)}` : `−${value}%`}`

/**
 * Agreed prices are commercial: a shop reads its own; staff who set them
 * (ord.discount) read any; staff who take orders (ord.create) read one shop's
 * at a time, to price that order. Drivers and warehouse can't.
 */
async function viewGuard(req: FastifyRequest<{ Querystring: { businessId?: string } }>) {
  authenticate(req)
  const { memberType, perms } = req.auth
  if (memberType === 'client_user' || memberType === 'owner' || perms.has('ord.discount')) return
  if (perms.has('ord.create') && req.query.businessId) return
  throw forbidden()
}

export default async function shopPriceRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { businessId?: string } }>('/shop-prices', { preHandler: viewGuard }, async (req) => {
    const shop = req.auth.memberType === 'client_user' ? (req.auth.businessId || 'none') : req.query.businessId
    const rows = db.prepare(`${SELECT} WHERE sp.workspace_id = ? ${shop ? 'AND sp.business_id = ?' : ''} ORDER BY b.name, sp.product_id IS NOT NULL, p.name`)
      .all(...[req.auth.workspaceId, ...(shop ? [shop] : [])])
    return { shopPrices: rows.map(shape) }
  })

  app.post<{ Body: JsonBody }>('/shop-prices', { preHandler: requirePerm('ord.discount') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const biz = db.prepare('SELECT id, name FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(b.businessId, req.auth.workspaceId)
    if (!biz) throw notFound('business not found')
    const productId = b.productId ? String(b.productId) : null
    const product = productId
      ? db.prepare('SELECT id, name, sale_price FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(productId, req.auth.workspaceId)
      : null
    if (productId && !product) throw badRequest('unknown product')
    const kind = b.kind === 'price' ? 'price' : b.kind === 'pct' ? 'pct' : null
    if (!kind) throw badRequest('kind must be price or pct')
    if (kind === 'price' && !productId) throw badRequest('a fixed price is for one product; use a percent for the whole catalog')
    const value = Math.round(Number(b.value) * 100) / 100
    if (kind === 'pct' && !(value > 0 && value <= 90)) throw badRequest('the discount must be between 0 and 90%')
    if (kind === 'price' && !(value > 0 && value < 1_000_000)) throw badRequest('the price must be more than 0')
    // A fixed price at or above the catalog price would never be charged (shop-prices.ts).
    if (kind === 'price' && product && value >= product.sale_price) throw badRequest(`a fixed price must be below the catalog price (€${Number(product.sale_price).toFixed(2)})`)
    const endsOn = b.endsOn ? String(b.endsOn) : null
    if (endsOn && !DATE.test(endsOn)) throw badRequest('endsOn must be YYYY-MM-DD')

    const existing = db.prepare("SELECT id FROM shop_prices WHERE workspace_id = ? AND business_id = ? AND COALESCE(product_id, '') = ?")
      .get(req.auth.workspaceId, biz.id, productId ?? '')
    const id = existing?.id ?? uid()
    if (existing) {
      db.prepare("UPDATE shop_prices SET kind = ?, value = ?, ends_on = ?, updated_at = datetime('now') WHERE id = ?").run(kind, value, endsOn, id)
    } else {
      db.prepare('INSERT INTO shop_prices (id, workspace_id, business_id, product_id, kind, value, ends_on, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, req.auth.workspaceId, biz.id, productId, kind, value, endsOn, req.auth.userId || null)
    }
    logActivity(req.auth, {
      kind: 'price.set', message: `Special price set for ${biz.name}: ${label(product?.name ?? null, kind, value)}`,
      ref: { type: 'business', id: biz.id },
    })
    return { shopPrice: shape(db.prepare(`${SELECT} WHERE sp.id = ?`).get(id)!) }
  })

  app.delete<{ Params: IdParams }>('/shop-prices/:id', { preHandler: requirePerm('ord.discount') }, async (req) => {
    const r = db.prepare(`${SELECT} WHERE sp.id = ? AND sp.workspace_id = ?`).get(req.params.id, req.auth.workspaceId)
    if (!r) throw notFound('price not found')
    db.prepare('DELETE FROM shop_prices WHERE id = ?').run(r.id)
    logActivity(req.auth, {
      kind: 'price.removed', message: `Special price removed for ${r.business_name}: ${label(r.product_name ?? null, r.kind, r.value)}`,
      ref: { type: 'business', id: r.business_id },
    })
    return { ok: true }
  })

  app.get<{ Querystring: { month?: string; from?: string; to?: string } }>('/shop-prices/report', { preHandler: requirePerm('ord.discount') }, async (req) => {
    const { from, to } = periodOf(req.query)
    // The month as the workspace lives it: Kosovo midnight, not UTC midnight.
    const tz = countryOf(req.auth.workspaceId).timeZone
    const next = new Date(Date.parse(`${to}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    const given = db.prepare(`
      SELECT o.business_id, b.name AS business_name, COUNT(DISTINCT o.id) AS orders,
             SUM((COALESCE(l.list_price, l.unit_price) - l.unit_price) * l.qty) AS discount
      FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN businesses b ON b.id = o.business_id
      WHERE o.workspace_id = ? AND l.shop_price_id IS NOT NULL AND o.stage != 'cancelled' AND b.deleted_at IS NULL
        AND o.placed_at >= ? AND o.placed_at < ?
      GROUP BY o.business_id
    `).all(req.auth.workspaceId, localDayStartUtc(from, tz), localDayStartUtc(next, tz)) as Row[]
    const rules = db.prepare(`${SELECT} WHERE sp.workspace_id = ? AND b.deleted_at IS NULL`).all(req.auth.workspaceId).map(shape)
    const ids = new Set([...given.map((g) => g.business_id), ...rules.map((r) => r.businessId)])
    const shops = [...ids].map((id) => {
      const g = given.find((x) => x.business_id === id)
      const mine = rules.filter((r) => r.businessId === id)
      return { businessId: id, businessName: g?.business_name ?? mine[0]?.businessName, prices: mine.length, orders: g?.orders ?? 0, discount: money(g?.discount ?? 0) }
    }).sort((a, b) => b.discount - a.discount || String(a.businessName).localeCompare(String(b.businessName)))
    return { from, to, shops, total: money(shops.reduce((s, x) => s + x.discount, 0)) }
  })
}
