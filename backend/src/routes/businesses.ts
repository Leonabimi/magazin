// routes/businesses.ts — clients the workspace supplies.
//
// Who does what (permissions.ts): anyone with ord.view reads them (a shop only
// its own record). Adding or removing a shop, and its portal logins, needs
// adm.users or ord.approve (Owner, General Manager). An edit is checked field by
// field: the credit limit and payment terms need fin.credit (Owner, Finance),
// every other field adm.users or ord.approve. Only fields whose value changes
// are checked, because the edit form sends the unchanged ones back.
// Reading: staff without fin.view (Warehouse, Drivers) get a shop's details but
// not its money (credit limit, balance, payment terms, shop credit) or the
// supplier's notes about it (auth.ts → seesMoney).
import type { FastifyInstance } from 'fastify'
import type { Auth, IdParams, JsonBody } from '../types.ts'
import { db, tx } from '../db.ts'
import {
  uid, money, businessCode, nowIso, badRequest, forbidden, notFound, oneOf } from '../util.ts'
import { requirePerm, existingLogin, refuseOperatorEmail, MIN_PASSWORD, seesMoney } from '../auth.ts'
import { newLoginPassword, sendInvite } from '../auth-links.ts'
import { logActivity } from '../events.ts'

const PALETTE = ['#A8552B', '#3F5A8C', '#5C6B3D', '#7A4A6E', '#2E6B6B', '#B8541C', '#465A30', '#8B4A4A', '#3D6B5A']
const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum']
const TERMS = [0, 7, 14, 30, 60, 90]
const DEFAULT_TERMS = 30

// credit: the shop credit it has now (shop-credit.ts), money we owe it; balance is what it owes.
const COLS = `id, code, name, city, address, vat_id, vat_number, kind, contact_name, email, phone, tier,
  credit_limit, balance, payment_terms_days, color, notes, status, created_at, updated_at,
  ROUND(MAX(0, (SELECT TOTAL(sc.amount) FROM shop_credits sc WHERE sc.workspace_id = businesses.workspace_id AND sc.business_id = businesses.id)), 2) AS credit`

/** Add or remove a shop, and its portal logins. */
const canManage = requirePerm('adm.users', 'ord.approve')
/** Edit a shop: anyone who may change some of its fields; each change is checked below. */
const canEdit = requirePerm('adm.users', 'ord.approve', 'fin.credit')

/** The columns that are Finance's to change; the rest are the shop's details. */
const CREDIT_COLS = ['credit_limit', 'payment_terms_days']
/** May this person change credit terms (`credit`) or the shop's details? The owner may do both. */
const mayChange = (auth: Auth, credit: boolean) => auth.memberType === 'owner' ||
  (credit ? auth.perms.has('fin.credit') : auth.perms.has('adm.users') || auth.perms.has('ord.approve'))
const refused = (credit: boolean) => credit
  ? forbidden('only Finance or the Owner can change credit limits and payment terms', { required_perm: ['fin.credit'] })
  : forbidden('only the Owner or General Manager can change shop details', { required_perm: ['adm.users', 'ord.approve'] })

/** A shop's own login reads its record without the supplier's internal notes about it. */
const forShop = <T extends Record<string, unknown> | undefined>(row: T): T => {
  if (row) delete row.notes
  return row
}
/** What staff who don't see money never get: what the shop owes and may owe, its terms, its credit, our notes on it. */
const MONEY_COLS = ['credit_limit', 'balance', 'payment_terms_days', 'credit', 'notes']
const withoutMoney = <T extends Record<string, unknown> | undefined>(row: T): T => {
  if (row) for (const k of MONEY_COLS) delete row[k]
  return row
}
/** A business row as this staff member may read it. */
const forStaff = <T extends Record<string, unknown> | undefined>(auth: Auth, row: T): T => seesMoney(auth) ? row : withoutMoney(row)

export default async function businessRoutes(app: FastifyInstance) {
  // ── GET /businesses ──
  app.get('/businesses', { preHandler: requirePerm('ord.view') }, async (req) => {
    let rows
    if (req.auth.memberType === 'client_user') {
      rows = db.prepare(`SELECT ${COLS} FROM businesses WHERE workspace_id = ? AND id = ? AND deleted_at IS NULL`)
        .all(req.auth.workspaceId, req.auth.businessId).map(forShop)
    } else {
      rows = db.prepare(`SELECT ${COLS} FROM businesses WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY name`)
        .all(req.auth.workspaceId).map((r) => forStaff(req.auth, r))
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
    return { business: forStaff(req.auth, row) }
  })

  // ── POST /businesses ──
  app.post<{ Body: JsonBody }>('/businesses', { preHandler: canManage }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const name = String(b.name || '').trim()
    if (!name) throw badRequest('name is required')
    const tier = oneOf(TIERS, b.tier) ? b.tier : 'Silver'
    const terms = oneOf(TERMS, Number(b.paymentTermsDays)) ? Number(b.paymentTermsDays) : DEFAULT_TERMS
    const creditLimit = money(b.creditLimit || 0)
    // A new shop starts with no credit and the usual terms; only Finance (or the owner) sets others.
    if ((creditLimit !== 0 || terms !== DEFAULT_TERMS) && !mayChange(req.auth, true)) throw refused(true)
    const row = tx(() => {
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
        credit_limit: creditLimit,
        terms,
        color: PALETTE[count % PALETTE.length],
        notes: b.notes || null,
      })
      logActivity(req.auth, {
        kind: 'business.created', message: `New business added: ${name}`,
        ref: { type: 'business', id, code },
      })
      return db.prepare(`SELECT ${COLS} FROM businesses WHERE id = ?`).get(id)
    })
    return { business: forStaff(req.auth, row) }
  })

  // ── PATCH /businesses/:id ── each changed field is checked against who may change it
  app.patch<{ Params: IdParams; Body: JsonBody }>('/businesses/:id', { preHandler: canEdit }, async (req) => {
    const cur = db.prepare('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!cur) throw notFound('business not found')
    const b: JsonBody = req.body ?? {}
    if (b.name != null && !String(b.name).trim()) throw badRequest('name is required')
    // Each field the body sets, as it would be stored (null: not set).
    const next: Record<string, unknown> = {
      name: b.name != null ? String(b.name).trim() : null, city: b.city, address: b.address,
      vat_id: b.vatId != null ? String(b.vatId).trim().toUpperCase() : null,
      vat_number: b.vatNumber != null ? String(b.vatNumber).replace(/\s/g, '').toUpperCase() : null,
      kind: b.kind === 'consumer' || b.kind === 'business' ? b.kind : null,
      contact_name: b.contactName, email: b.email, phone: b.phone, notes: b.notes,
      tier: b.tier != null && oneOf(TIERS, b.tier) ? b.tier : null,
      credit_limit: b.creditLimit != null ? money(b.creditLimit) : null,
      payment_terms_days: b.paymentTermsDays != null && oneOf(TERMS, Number(b.paymentTermsDays)) ? Number(b.paymentTermsDays) : null,
    }
    // Only real changes are checked and written: the edit form sends unchanged values back.
    const changes = Object.entries(next).filter(([col, v]) => v != null && String(v) !== String(cur[col] ?? ''))
    for (const credit of [true, false]) {
      if (changes.some(([col]) => CREDIT_COLS.includes(col) === credit) && !mayChange(req.auth, credit)) throw refused(credit)
    }
    if (changes.length) {
      tx(() => {
        db.prepare(`UPDATE businesses SET ${changes.map(([col]) => `${col} = @${col}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`)
          .run({ ...Object.fromEntries(changes), id: cur.id })
        logActivity(req.auth, {
          kind: 'business.updated', message: `Business updated: ${next.name || cur.name}`,
          ref: { type: 'business', id: cur.id, code: cur.code },
        })
      })
    }
    const row = db.prepare(`SELECT ${COLS} FROM businesses WHERE id = ?`).get(cur.id)
    return { business: forStaff(req.auth, row) }
  })

  // ── DELETE /businesses/:id ── soft delete
  app.delete<{ Params: IdParams }>('/businesses/:id', { preHandler: canManage }, async (req) => {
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
  app.get<{ Params: IdParams }>('/businesses/:id/contacts', { preHandler: canManage }, async (req) => {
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
  app.post<{ Params: IdParams; Body: JsonBody }>('/businesses/:id/contacts', { preHandler: canManage }, async (req) => {
    const biz = db.prepare('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.auth.workspaceId)
    if (!biz) throw notFound('business not found')
    const b: JsonBody = req.body ?? {}
    const name = String(b.name || '').trim() || biz.contact_name || `${biz.name} contact`
    const email = String(b.email || biz.email || '').trim().toLowerCase()
    if (!email.includes('@')) throw badRequest('a valid email is required')
    if (b.password && String(b.password).length < MIN_PASSWORD) throw badRequest(`the password must be at least ${MIN_PASSWORD} characters`)
    refuseOperatorEmail(email)

    const out = tx(() => {
      // As for POST /team: an email that already has a login can only be one of this
      // workspace's own members (a disabled one comes back); else EMAIL_IN_USE (auth.ts).
      const existing = existingLogin(req.auth.workspaceId, email)?.member
      if (existing && existing.status !== 'disabled') throw badRequest('this person already has access to this workspace')
      let temp = null
      let invite = false
      let userId = existing?.user_id
      if (!userId) {
        // Invite email, the admin's password, or a temporary one (auth-links.ts).
        const pw = newLoginPassword(b.password)
        temp = pw.temp
        invite = pw.invite
        userId = uid()
        db.prepare('INSERT INTO users (id, email, password_hash, name, phone, avatar_color) VALUES (?,?,?,?,?,?)')
          .run(userId, email, pw.hash, name, b.phone || null, biz.color || '#A8552B')
      }
      const memberId = existing ? existing.id : uid()
      if (existing) {
        db.prepare("UPDATE workspace_members SET member_type = 'client_user', role_key = 'client', business_id = ?, status = 'active' WHERE id = ?")
          .run(biz.id, memberId)
      } else {
        db.prepare(`
          INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, business_id, status, joined_at)
          VALUES (?, ?, ?, 'client_user', 'client', ?, ?, ?)
        `).run(memberId, req.auth.workspaceId, userId, biz.id, invite ? 'invited' : 'active', invite ? null : nowIso())
      }
      logActivity(req.auth, {
        kind: 'business.contact_added', message: `Client login created for ${biz.name}: ${email}`,
        ref: { type: 'business', id: biz.id, code: biz.code },
      })
      return { contact: { id: memberId, name, email, status: invite ? 'invited' : 'active' }, tempPassword: temp, invite }
    })
    const emailed = out.invite ? await sendInvite(out.contact.id, req.auth.name, req.log) : false
    return { contact: out.contact, tempPassword: out.tempPassword, invited: out.invite, emailed }
  })
}
