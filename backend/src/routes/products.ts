// routes/products.ts — catalog + single-warehouse stock.
import type { FastifyInstance } from 'fastify'
import type { Auth, IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import {
  uid, money, bool, jsonBools, badRequest, forbidden, notFound } from '../util.ts'
import { requirePerm, seesMoney } from '../auth.ts'
import { logActivity } from '../events.ts'
import { countryOf } from '../countries.ts'


const SELECT_COLS = `
  id, sku, name, brand, supplier, category, description, image_url, barcode, abv,
  unit, units_per_case, volume, cost_price, sale_price, vat_rate,
  min_order_qty, reorder_qty, par_level, weight_kg, width_cm, height_cm, depth_cm,
  active, featured, perishable, age_restricted, returnable, deposit,
  on_hand, reserved, (on_hand - reserved) AS available,
  created_at, updated_at
`
const BOOL_KEYS = ['active', 'featured', 'perishable', 'age_restricted', 'returnable']
// What the distributor pays and who it buys from are its business, not the shop's.
const SHOP_HIDDEN = ['cost_price', 'supplier']
// Staff who don't see money (Warehouse; auth.ts → seesMoney) don't get what it pays either.
const STAFF_HIDDEN = ['cost_price']

/** A product as this person may read it: a shop without cost and supplier, staff without fin.view without cost. */
function outProduct(row: Row | undefined, auth: Auth) {
  const hidden = auth.memberType === 'client_user' ? SHOP_HIDDEN : seesMoney(auth) ? [] : STAFF_HIDDEN
  if (row) for (const k of hidden) delete row[k]
  return jsonBools(row, BOOL_KEYS)
}
/** Setting a purchase price is for those who may see it. */
const costRefused = () => forbidden('only the Owner, the General Manager or Finance can set purchase prices', { required_perm: ['fin.view'] })

/**
 * Inserts one product (plus its opening-stock movement). Shared by POST
 * /products and the CSV import; callers validate and run it in a transaction.
 */
function insertProduct(auth: { workspaceId: string; userId: string }, b: JsonBody, id: string, sku: string, name: string, salePrice: number, vat: number, opening: number) {
  db.prepare(`
    INSERT INTO products
      (id, workspace_id, sku, name, brand, supplier, category, description, image_url, barcode,
       abv, unit, units_per_case, volume, cost_price, sale_price, vat_rate,
       min_order_qty, reorder_qty, par_level, active, featured, perishable, age_restricted, returnable, deposit, on_hand)
    VALUES
      (@id, @ws, @sku, @name, @brand, @supplier, @category, @description, @image_url, @barcode,
       @abv, @unit, @units_per_case, @volume, @cost_price, @sale_price, @vat_rate,
       @min_order_qty, @reorder_qty, @par_level, @active, @featured, @perishable, @age_restricted, @returnable, @deposit, @on_hand)
  `).run({
    id, ws: auth.workspaceId, sku, name,
    brand: b.brand || null, supplier: b.supplier || null,
    category: b.category || 'Other', description: b.description || null,
    image_url: b.imageUrl || null, barcode: b.barcode || null,
    abv: b.abv != null ? Number(b.abv) : null,
    unit: b.unit || 'bottle',
    units_per_case: Math.max(1, Math.round(Number(b.unitsPerCase) || 1)),
    volume: b.volume || null,
    cost_price: Number(b.costPrice) > 0 ? money(b.costPrice) : null,
    sale_price: money(salePrice), vat_rate: vat,
    min_order_qty: Math.max(1, Math.round(Number(b.minOrderQty) || 1)),
    reorder_qty: Math.max(0, Math.round(Number(b.reorderQty) || 0)),
    par_level: Math.max(0, Math.round(Number(b.parLevel) || 0)),
    active: b.active === false ? 0 : 1,
    featured: bool(b.featured),
    perishable: bool(b.perishable),
    age_restricted: bool(b.ageRestricted),
    returnable: bool(b.returnable),
    deposit: Number(b.deposit) > 0 ? money(b.deposit) : 0,
    on_hand: opening,
  })
  if (opening > 0) {
    db.prepare(`
      INSERT INTO inventory_movements (id, workspace_id, product_id, kind, on_hand_delta, performed_by, note)
      VALUES (?, ?, ?, 'receive', ?, ?, 'opening stock')
    `).run(uid(), auth.workspaceId, id, opening, auth.userId)
  }
}

export default async function productRoutes(app: FastifyInstance) {
  // ── GET /products ──
  app.get('/products', { preHandler: requirePerm('inv.view') }, async (req) => {
    const clientView = req.auth.memberType === 'client_user'
    const rows = db.prepare(`
      SELECT ${SELECT_COLS} FROM products
      WHERE workspace_id = ? AND deleted_at IS NULL
      ${clientView ? 'AND active = 1' : ''}
      ORDER BY category, name
    `).all(req.auth.workspaceId)
    return { products: rows.map((r) => outProduct(r, req.auth)) }
  })

  // ── GET /products/:id ──
  app.get<{ Params: IdParams }>('/products/:id', { preHandler: requirePerm('inv.view') }, async (req) => {
    const row = db.prepare(`SELECT ${SELECT_COLS} FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`)
      .get(req.params.id, req.auth.workspaceId)
    if (!row) throw notFound('product not found')
    return { product: outProduct(row, req.auth) }
  })

  // ── POST /products ──
  app.post<{ Body: JsonBody }>('/products', { preHandler: requirePerm('inv.edit') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const name = String(b.name || '').trim()
    const salePrice = Number(b.salePrice)
    if (!name) throw badRequest('name is required')
    if (!(salePrice > 0)) throw badRequest('salePrice must be greater than 0')
    const sku = String(b.sku || '').trim() || `SKU-${Date.now().toString(36).toUpperCase()}`
    if (db.prepare('SELECT 1 FROM products WHERE workspace_id = ? AND sku = ?').get(req.auth.workspaceId, sku)) {
      throw badRequest(`SKU "${sku}" already exists`)
    }
    const { vatRates, standardVat } = countryOf(req.auth.workspaceId)
    if (b.vatRate != null && b.vatRate !== '' && !vatRates.includes(Number(b.vatRate))) throw badRequest(`VAT must be one of ${vatRates.join(', ')}%`)
    const vat = b.vatRate != null && b.vatRate !== '' ? Number(b.vatRate) : standardVat
    const opening = Math.max(0, Math.round(Number(b.openingStock) || 0))
    if (b.costPrice != null && b.costPrice !== '' && !seesMoney(req.auth)) throw costRefused()
    const id = uid()

    tx(() => {
      insertProduct(req.auth, b, id, sku, name, salePrice, vat, opening)
      logActivity(req.auth, {
        kind: 'product.created', message: `Product added: ${name}`,
        ref: { type: 'product', id, sku },
      })
    })

    const row = db.prepare(`SELECT ${SELECT_COLS} FROM products WHERE id = ?`).get(id)
    return { product: outProduct(row, req.auth) }
  })

  // ── POST /products/import ── a whole catalog at once (from a spreadsheet).
  // Rows match existing products by SKU: new SKUs are created (with their
  // opening stock), known ones get their name/prices/details updated (stock is
  // left alone; that moves through receiving). All-or-nothing: any row error
  // and nothing is saved. dryRun: true only reports what would happen.
  // 5,000 rows with every column are about 1.4 MB, above Fastify's 1 MB default.
  app.post<{ Body: { rows?: unknown; dryRun?: boolean } }>('/products/import', { preHandler: requirePerm('inv.edit'), bodyLimit: 8 * 1024 * 1024 }, async (req) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows as Record<string, unknown>[] : []
    if (!rows.length) throw badRequest('the file has no product rows')
    if (rows.length > 5000) throw badRequest('import at most 5,000 products at a time')
    const ws = req.auth.workspaceId
    const { vatRates, standardVat } = countryOf(ws)
    const bySku = new Map(db.prepare<[string], { id: string; sku: string; name: string }>(
      'SELECT id, sku, name FROM products WHERE workspace_id = ? AND deleted_at IS NULL').all(ws).map((p) => [p.sku.toUpperCase(), p]))
    const str = (v: unknown) => String(v ?? '').trim()
    // Spreadsheets in Spain write 12,50; accept both decimal marks (and drop a € sign).
    const num = (v: unknown) => { const t = str(v).replace(/[€\s]/g, '').replace(',', '.'); return t === '' ? null : Number(t) }
    const errors: { row: number; message: string }[] = []
    const plan: { existing?: { id: string; name: string }; sku: string; b: JsonBody; price: number | null; vat: number | null; stock: number }[] = []
    const seen = new Set<string>()
    rows.forEach((r, i) => {
      const row = i + 2 // row 1 is the header
      const fail = (message: string) => errors.push({ row, message })
      const sku = str(r.sku)
      if (!sku) return fail('SKU is missing')
      if (seen.has(sku.toUpperCase())) return fail(`SKU ${sku} appears more than once`)
      seen.add(sku.toUpperCase())
      const existing = bySku.get(sku.toUpperCase())
      const name = str(r.name)
      if (!existing && !name) return fail(`new SKU ${sku} needs a name`)
      const price = num(r.salePrice)
      if (price !== null && !(price > 0)) return fail('price must be a number above 0')
      if (!existing && price === null) return fail(`new SKU ${sku} needs a price`)
      const vat = num(r.vatRate)
      if (vat !== null && !vatRates.includes(vat)) return fail(`VAT must be one of ${vatRates.join(', ')}`)
      const cost = num(r.costPrice)
      if (cost !== null && !(cost >= 0)) return fail('cost must be a number')
      const stock = num(r.openingStock)
      if (stock !== null && !(Number.isInteger(stock) && stock >= 0)) return fail('stock must be a whole number')
      for (const k of ['parLevel', 'unitsPerCase']) {
        const n = num(r[k])
        if (n !== null && !(Number.isInteger(n) && n >= 0)) return fail(`${k === 'parLevel' ? 'par level' : 'units per case'} must be a whole number`)
      }
      const b: JsonBody = {
        name: name || undefined, category: str(r.category) || undefined, brand: str(r.brand) || undefined,
        barcode: str(r.barcode) || undefined, unit: str(r.unit) || undefined, volume: str(r.volume) || undefined,
        costPrice: cost ?? undefined, parLevel: num(r.parLevel) ?? undefined, unitsPerCase: num(r.unitsPerCase) ?? undefined,
      }
      plan.push({ existing, sku, b, price, vat, stock: stock ?? 0 })
    })
    // A purchase price in the file is refused, not dropped, for those who may not set one.
    if (!seesMoney(req.auth) && plan.some((p) => p.b.costPrice != null)) throw costRefused()
    const created = plan.filter((p) => !p.existing).length
    const updated = plan.length - created
    if (errors.length || req.body?.dryRun) return { applied: false, created, updated, errors: errors.slice(0, 200) }

    tx(() => {
      const upd = db.prepare(`
        UPDATE products SET
          name = COALESCE(@name, name), category = COALESCE(@category, category), brand = COALESCE(@brand, brand),
          barcode = COALESCE(@barcode, barcode), unit = COALESCE(@unit, unit), volume = COALESCE(@volume, volume),
          sale_price = COALESCE(@sale_price, sale_price), vat_rate = COALESCE(@vat_rate, vat_rate),
          cost_price = COALESCE(@cost_price, cost_price), par_level = COALESCE(@par_level, par_level),
          units_per_case = COALESCE(@units_per_case, units_per_case), updated_at = datetime('now')
        WHERE id = @id`)
      for (const p of plan) {
        if (p.existing) {
          upd.run({
            id: p.existing.id, name: p.b.name ?? null, category: p.b.category ?? null, brand: p.b.brand ?? null,
            barcode: p.b.barcode ?? null, unit: p.b.unit ?? null, volume: p.b.volume ?? null,
            sale_price: p.price !== null ? money(p.price) : null, vat_rate: p.vat,
            cost_price: p.b.costPrice != null && Number(p.b.costPrice) > 0 ? money(p.b.costPrice) : null,
            par_level: p.b.parLevel ?? null, units_per_case: p.b.unitsPerCase != null ? Math.max(1, Number(p.b.unitsPerCase)) : null,
          })
        } else {
          insertProduct(req.auth, p.b, uid(), p.sku, String(p.b.name), p.price!, p.vat ?? standardVat, p.stock)
        }
      }
      logActivity(req.auth, {
        kind: 'product.imported',
        message: `Catalog import: ${created} new product${created === 1 ? '' : 's'}, ${updated} updated`,
      })
    })
    return { applied: true, created, updated, errors: [] }
  })

  // ── PATCH /products/:id ──
  app.patch<{ Params: IdParams; Body: JsonBody }>('/products/:id', { preHandler: requirePerm('inv.edit') }, async (req) => {
    const cur = db.prepare('SELECT * FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!cur) throw notFound('product not found')
    const b: JsonBody = req.body ?? {}
    if (b.name != null && !String(b.name).trim()) throw badRequest('name is required')
    const map: Record<string, unknown> = {
      name: b.name != null ? String(b.name).trim() : null, brand: b.brand, supplier: b.supplier, category: b.category,
      description: b.description, image_url: b.imageUrl, barcode: b.barcode,
      unit: b.unit, volume: b.volume,
    }
    if (b.abv != null && Number(b.abv) >= 0) { map.abv = Number(b.abv) }
    const sets: string[] = []
    const vals: Record<string, unknown> = {}
    for (const [col, v] of Object.entries(map)) {
      if (v != null) { sets.push(`${col} = @${col}`); vals[col] = v }
    }
    if (b.salePrice != null) {
      if (!(Number(b.salePrice) > 0)) throw badRequest('salePrice must be greater than 0')
      sets.push('sale_price = @sale_price'); vals.sale_price = money(b.salePrice)
    }
    // Any cost from someone who can't see it is refused, even an unchanged one: answering
    // "unchanged" differently from "changed" would let them guess the hidden price.
    if (b.costPrice != null && b.costPrice !== '' && !seesMoney(req.auth)) throw costRefused()
    // A cost of 0 clears it: unknown, as for a product added without one (the margin then estimates it).
    if (b.costPrice != null && b.costPrice !== '' && Number(b.costPrice) >= 0) { sets.push('cost_price = @cost_price'); vals.cost_price = Number(b.costPrice) > 0 ? money(b.costPrice) : null }
    // The product's current rate is fine as is (it may predate a country change).
    if (b.vatRate != null && b.vatRate !== '' && Number(b.vatRate) !== cur.vat_rate) {
      const { vatRates } = countryOf(req.auth.workspaceId)
      if (!vatRates.includes(Number(b.vatRate))) throw badRequest(`VAT must be one of ${vatRates.join(', ')}%`)
      sets.push('vat_rate = @vat_rate'); vals.vat_rate = Number(b.vatRate)
    }
    if (b.parLevel != null) { sets.push('par_level = @par_level'); vals.par_level = Math.max(0, Math.round(Number(b.parLevel))) }
    if (b.reorderQty != null) { sets.push('reorder_qty = @reorder_qty'); vals.reorder_qty = Math.max(0, Math.round(Number(b.reorderQty))) }
    if (b.minOrderQty != null) { sets.push('min_order_qty = @min_order_qty'); vals.min_order_qty = Math.max(1, Math.round(Number(b.minOrderQty))) }
    if (b.unitsPerCase != null) { sets.push('units_per_case = @units_per_case'); vals.units_per_case = Math.max(1, Math.round(Number(b.unitsPerCase))) }
    if (typeof b.active === 'boolean') { sets.push('active = @active'); vals.active = bool(b.active) }
    if (typeof b.featured === 'boolean') { sets.push('featured = @featured'); vals.featured = bool(b.featured) }
    if (typeof b.perishable === 'boolean') { sets.push('perishable = @perishable'); vals.perishable = bool(b.perishable) }
    if (typeof b.ageRestricted === 'boolean') { sets.push('age_restricted = @age_restricted'); vals.age_restricted = bool(b.ageRestricted) }
    if (typeof b.returnable === 'boolean') { sets.push('returnable = @returnable'); vals.returnable = bool(b.returnable) }
    if (b.deposit != null && b.deposit !== '' && Number(b.deposit) >= 0) { sets.push('deposit = @deposit'); vals.deposit = money(b.deposit) }

    if (sets.length) {
      sets.push("updated_at = datetime('now')")
      db.prepare(`UPDATE products SET ${sets.join(', ')} WHERE id = @id`).run({ ...vals, id: cur.id })
      logActivity(req.auth, {
        kind: 'product.updated', message: `Product updated: ${b.name || cur.name}`,
        ref: { type: 'product', id: cur.id, sku: cur.sku },
      })
    }
    const row = db.prepare(`SELECT ${SELECT_COLS} FROM products WHERE id = ?`).get(cur.id)
    return { product: outProduct(row, req.auth) }
  })

  // ── DELETE /products/:id ── soft delete
  app.delete<{ Params: IdParams }>('/products/:id', { preHandler: requirePerm('inv.edit') }, async (req) => {
    const cur = db.prepare('SELECT * FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!cur) throw notFound('product not found')
    if (cur.reserved > 0) {
      throw badRequest('product has reserved stock on open orders — cancel those orders first')
    }
    // Loaded in a van that the warehouse hasn't counted yet: it is still out there (van.ts).
    if (db.prepare("SELECT 1 FROM van_load_lines l JOIN van_loads v ON v.id = l.load_id WHERE l.product_id = ? AND v.status != 'checked'").get(cur.id)) {
      throw badRequest('this product is in a van — count the van at the warehouse first')
    }
    db.prepare("UPDATE products SET deleted_at = datetime('now'), active = 0 WHERE id = ?").run(cur.id)
    logActivity(req.auth, {
      kind: 'product.deleted', message: `Product removed: ${cur.name}`,
      severity: 'warning', ref: { type: 'product', id: cur.id, sku: cur.sku },
    })
    return { ok: true }
  })

  // ── POST /products/:id/receive ── add stock
  app.post<{ Params: IdParams; Body: JsonBody }>('/products/:id/receive', { preHandler: requirePerm('inv.receive') }, async (req) => {
    const cur = db.prepare('SELECT * FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!cur) throw notFound('product not found')
    const qty = Math.round(Number(req.body?.qty))
    if (!(qty > 0)) throw badRequest('qty must be a positive integer')
    tx(() => {
      db.prepare("UPDATE products SET on_hand = on_hand + ?, updated_at = datetime('now') WHERE id = ?").run(qty, cur.id)
      db.prepare(`
        INSERT INTO inventory_movements (id, workspace_id, product_id, kind, on_hand_delta, performed_by, note)
        VALUES (?, ?, ?, 'receive', ?, ?, ?)
      `).run(uid(), req.auth.workspaceId, cur.id, qty, req.auth.userId, req.body?.note || null)
      logActivity(req.auth, {
        kind: 'stock.received', message: `Received ${qty} × ${cur.name}`,
        severity: 'ok', ref: { type: 'product', id: cur.id, sku: cur.sku },
      })
    })
    const row = db.prepare(`SELECT ${SELECT_COLS} FROM products WHERE id = ?`).get(cur.id)
    return { ok: true, product: outProduct(row, req.auth) }
  })
}
