// routes/businesses.ts — clients the workspace supplies.
import type { FastifyInstance } from 'fastify'
import type { IdParams, JsonBody } from '../types.ts'
import { db, tx } from '../db.ts'
import {
  uid, money, businessCode, nowIso, badRequest, notFound, oneOf } from '../util.ts'
import { requirePerm, hashPassword, tempPassword, MIN_PASSWORD } from '../auth.ts'
import { logActivity } from '../events.ts'

const PALETTE = ['#A8552B', '#3F5A8C', '#5C6B3D', '#7A4A6E', '#2E6B6B', '#B8541C', '#465A30', '#8B4A4A', '#3D6B5A']
const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum']
const TERMS = [0, 7, 14, 30, 60, 90]

// credit: the shop credit it has now (shop-credit.ts), money we owe it; balance is what it owes.
const COLS = `id, code, name, city, address, vat_id, vat_number, kind, contact_name, email, phone, tier,
  credit_limit, balance, payment_terms_days, color, notes, status, created_at, updated_at,
  ROUND(MAX(0, (SELECT TOTAL(sc.amount) FROM shop_credits sc WHERE sc.workspace_id = businesses.workspace_id AND sc.business_id = businesses.id)), 2) AS credit`

const canWrite = requirePerm('adm.users', 'ord.approve', 'fin.credit')

/** A shop's own login reads its record without the supplier's internal notes about it. */
const forShop = <T extends Record<string, unknown> | undefined>(row: T): T => {
  if (row) delete row.notes
  return row
}

export default async function businessRoutes(app: FastifyInstance) {
  // ── GET /businesses ──
  app.get('/businesses', { preHandler: requirePerm('ord.view') }, async (req) => {
    let rows
    if (req.auth.memberType === 'client_user') {
      rows = db.prepare(`SELECT ${COLS} FROM businesses WHERE workspace_id = ? AND id = ? AND deleted_at IS NULL`)
        .all(req.auth.workspaceId, req.auth.businessId).map(forShop)
    } else {
      rows = db.prepare(`SELECT ${COLS} FROM businesses WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY name`)
        .all(req.auth.workspaceId)
    }
    return { businesses: rows }
  })

  // ── GET /businesses/:id ──
  app.get<{ Params: IdParams }>('/businesses/:id', { preHandler: requirePerm('ord.view') }, async (req) => {
    const row = db.prepare(`SELECT ${COLS} FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`)
      .get(req.params.id, req.auth.workspaceId)
    if (!row) throw notFound('business not found')
    if (req.auth.memberType === 'client_user') {
      if (row.id !== req.auth.businessId) throw notFound('business not found')
      return { business: forShop(row) }
    }
    return { business: row }
  })

  // ── POST /businesses ──
  app.post<{ Body: JsonBody }>('/businesses', { preHandler: canWrite }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const name = String(b.name || '').trim()
    if (!name) throw badRequest('name is required')
    const tier = oneOf(TIERS, b.tier) ? b.tier : 'Silver'
    const terms = oneOf(TERMS, Number(b.paymentTermsDays)) ? Number(b.paymentTermsDays) : 30
    const count = db.prepare('SELECT COUNT(*) c FROM businesses WHERE workspace_id = ?').get(req.auth.workspaceId)!.c
    const id = uid()
    const code = businessCode(req.auth.workspaceId)
    db.prepare(`
      INSERT INTO businesses
        (id, workspace_id, code, name, city, address, vat_id, vat_number, kind, contact_name, email, phone, tier,
         credit_limit, payment_terms_days, color, notes)
      VALUES (@id, @ws, @code, @name, @city, @address, @vat_id, @vat_number, @kind, @contact_name, @email, @phone, @tier,
         @credit_limit, @terms, @color, @notes)
    `).run({
      id, ws: req.auth.workspaceId, code, name,
      city: String(b.city || '').trim(),
      address: b.address || null,
      vat_id: String(b.vatId || '').trim().toUpperCase() || null,
      vat_number: String(b.vatNumber || '').replace(/\s/g, '').toUpperCase() || null,
      kind: b.kind === 'consumer' ? 'consumer' : 'business',
      contact_name: b.contactName || null,
      email: b.email || null,
      phone: b.phone || null,
      tier,
      credit_limit: money(b.creditLimit || 0),
      terms,
      color: PALETTE[count % PALETTE.length],
      notes: b.notes || null,
    })
    logActivity(req.auth, {
      kind: 'business.created', message: `New business added: ${name}`,
      ref: { type: 'business', id, code },
    })
    const row = db.prepare(`SELECT ${COLS} FROM businesses WHERE id = ?`).get(id)
    return { business: row }
  })

  // ── PATCH /businesses/:id ──
  app.patch<{ Params: IdParams; Body: JsonBody }>('/businesses/:id', { preHandler: canWrite }, async (req) => {
    const cur = db.prepare('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!cur) throw notFound('business not found')
    const b: JsonBody = req.body ?? {}
    if (b.name != null && !String(b.name).trim()) throw badRequest('name is required')
    const map: Record<string, unknown> = {
      name: b.name != null ? String(b.name).trim() : null, city: b.city, address: b.address,
      vat_id: b.vatId != null ? String(b.vatId).trim().toUpperCase() : null,
      vat_number: b.vatNumber != null ? String(b.vatNumber).replace(/\s/g, '').toUpperCase() : null,
      kind: b.kind === 'consumer' || b.kind === 'business' ? b.kind : null,
      contact_name: b.contactName, email: b.email, phone: b.phone, notes: b.notes,
    }
    const sets: string[] = []
    const vals: Record<string, unknown> = {}
    for (const [col, v] of Object.entries(map)) {
      if (v != null) { sets.push(`${col} = @${col}`); vals[col] = v }
    }
    if (b.tier != null && oneOf(TIERS, b.tier)) { sets.push('tier = @tier'); vals.tier = b.tier }
    if (b.creditLimit != null) { sets.push('credit_limit = @credit_limit'); vals.credit_limit = money(b.creditLimit) }
    if (b.paymentTermsDays != null && oneOf(TERMS, Number(b.paymentTermsDays))) {
      sets.push('payment_terms_days = @terms'); vals.terms = Number(b.paymentTermsDays)
    }
    if (sets.length) {
      sets.push("updated_at = datetime('now')")
      db.prepare(`UPDATE businesses SET ${sets.join(', ')} WHERE id = @id`).run({ ...vals, id: cur.id })
      logActivity(req.auth, {
        kind: 'business.updated', message: `Business updated: ${b.name || cur.name}`,
        ref: { type: 'business', id: cur.id, code: cur.code },
      })
    }
    const row = db.prepare(`SELECT ${COLS} FROM businesses WHERE id = ?`).get(cur.id)
    return { business: row }
  })

  // ── DELETE /businesses/:id ── soft delete
  app.delete<{ Params: IdParams }>('/businesses/:id', { preHandler: canWrite }, async (req) => {
    const cur = db.prepare('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!cur) throw notFound('business not found')
    const openOrders = db.prepare(`
      SELECT COUNT(*) c FROM orders WHERE business_id = ? AND stage NOT IN ('delivered','cancelled')
    `).get(cur.id)!.c
    if (openOrders > 0) throw badRequest('business has orders in progress — close them before removing')
    tx(() => {
      db.prepare("UPDATE businesses SET deleted_at = datetime('now'), status = 'archived' WHERE id = ?").run(cur.id)
      db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE business_id = ?").run(cur.id)
      logActivity(req.auth, {
        kind: 'business.deleted', message: `Business removed: ${cur.name}`,
        severity: 'warning', ref: { type: 'business', id: cur.id, code: cur.code },
      })
    })
    return { ok: true }
  })

  // ── GET /businesses/:id/contacts ── the business's client-portal logins
  app.get<{ Params: IdParams }>('/businesses/:id/contacts', { preHandler: canWrite }, async (req) => {
    const biz = db.prepare('SELECT id FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!biz) throw notFound('business not found')
    const rows = db.prepare(`
      SELECT wm.id, wm.status, u.name, u.email, u.phone
      FROM workspace_members wm JOIN users u ON u.id = wm.user_id
      WHERE wm.workspace_id = ? AND wm.business_id = ? AND wm.member_type = 'client_user'
      ORDER BY u.name
    `).all(req.auth.workspaceId, biz.id)
    return { contacts: rows }
  })

  // ── POST /businesses/:id/contacts ── create a client-portal login
  app.post<{ Params: IdParams; Body: JsonBody }>('/businesses/:id/contacts', { preHandler: canWrite }, async (req) => {
    const biz = db.prepare('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!biz) throw notFound('business not found')
    const b: JsonBody = req.body ?? {}
    const name = String(b.name || '').trim() || biz.contact_name || `${biz.name} contact`
    const email = String(b.email || biz.email || '').trim().toLowerCase()
    if (!email.includes('@')) throw badRequest('a valid email is required')
    if (b.password && String(b.password).length < MIN_PASSWORD) throw badRequest(`the password must be at least ${MIN_PASSWORD} characters`)

    const out = tx(() => {
      let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
      let temp = null
      if (!user) {
        const initial = b.password ? String(b.password) : tempPassword()
        temp = b.password ? null : initial
        const userId = uid()
        db.prepare('INSERT INTO users (id, email, password_hash, name, phone, avatar_color) VALUES (?,?,?,?,?,?)')
          .run(userId, email, hashPassword(initial), name, b.phone || null, biz.color || '#A8552B')
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)!
      }
      const existing = db.prepare('SELECT * FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
        .get(req.auth.workspaceId, user.id)
      if (existing && existing.status !== 'disabled') throw badRequest('this person already has access to this workspace')
      const memberId = existing ? existing.id : uid()
      if (existing) {
        db.prepare("UPDATE workspace_members SET member_type = 'client_user', role_key = 'client', business_id = ?, status = 'active' WHERE id = ?")
          .run(biz.id, memberId)
      } else {
        db.prepare(`
          INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, business_id, status, joined_at)
          VALUES (?, ?, ?, 'client_user', 'client', ?, 'active', ?)
        `).run(memberId, req.auth.workspaceId, user.id, biz.id, nowIso())
      }
      logActivity(req.auth, {
        kind: 'business.contact_added', message: `Client login created for ${biz.name}: ${email}`,
        ref: { type: 'business', id: biz.id, code: biz.code },
      })
      return { contact: { id: memberId, name, email }, tempPassword: temp }
    })
    return out
  })
}
