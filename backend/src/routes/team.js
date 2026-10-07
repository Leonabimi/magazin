// routes/team.js — workspace members (owner + employees).
import { db, tx } from '../db.js'
import { uid, nowIso, badRequest, notFound, forbidden } from '../util.js'
import { requirePerm } from '../auth.js'
import { hashPassword } from '../auth.js'
import { logActivity } from '../events.js'

const EMP_ROLES = ['manager', 'finance', 'warehouse', 'driver']
const ROLE_COLOR = {
  manager: 'linear-gradient(135deg,#3B82F6,#1E3A8A)',
  finance: 'linear-gradient(135deg,#10B981,#065F46)',
  warehouse: 'linear-gradient(135deg,#A855F7,#581C87)',
  driver: 'linear-gradient(135deg,#F59E0B,#92400E)',
}

const MEMBER_COLS = `
  SELECT wm.id, wm.user_id, wm.member_type, wm.role_key, wm.status,
         wm.phone AS member_phone, wm.invited_at, wm.joined_at,
         u.name, u.email, u.phone AS user_phone, u.avatar_color
  FROM workspace_members wm JOIN users u ON u.id = wm.user_id
  WHERE wm.workspace_id = ? AND wm.member_type IN ('owner','employee')
  ORDER BY CASE wm.member_type WHEN 'owner' THEN 0 ELSE 1 END, u.name
`

function outMember(m) {
  return {
    id: m.id,
    user_id: m.user_id,
    name: m.name,
    email: m.email,
    phone: m.member_phone || m.user_phone || '',
    role_key: m.role_key,
    member_type: m.member_type,
    status: m.status,
    invited_at: m.invited_at,
    joined_at: m.joined_at,
    color: ROLE_COLOR[m.role_key] || null,
  }
}

function tempPassword() {
  const w = ['amber', 'basil', 'cedar', 'delta', 'ember', 'flint', 'grove', 'harbor']
  return `${w[Math.floor(Math.random() * w.length)]}-${Math.floor(1000 + Math.random() * 9000)}`
}

export default async function teamRoutes(app) {
  // ── GET /team ── any staff/owner may see colleague names (dispatch, hand-offs);
  // client-portal users may not.
  app.get('/team', { preHandler: requirePerm('adm.users', 'ord.view', 'log.view') }, async (req) => {
    if (req.auth.memberType === 'client_user') throw forbidden('team is not visible to client accounts')
    const rows = db.prepare(MEMBER_COLS).all(req.auth.workspaceId)
    return { members: rows.map(outMember) }
  })

  // ── POST /team ── invite an employee
  app.post('/team', { preHandler: requirePerm('adm.users') }, async (req) => {
    const b = req.body || {}
    const name = String(b.name || '').trim()
    const email = String(b.email || '').trim().toLowerCase()
    const roleKey = b.roleKey || b.role || b.role_key || 'manager'
    if (!name) throw badRequest('name is required')
    if (!email.includes('@')) throw badRequest('a valid email is required')
    if (!EMP_ROLES.includes(roleKey)) throw badRequest(`role must be one of ${EMP_ROLES.join(', ')}`)

    const out = tx(() => {
      let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
      let temp = null
      if (!user) {
        // The admin may set an initial password; otherwise generate a temp one.
        const initial = b.password && String(b.password).length >= 6 ? String(b.password) : tempPassword()
        temp = b.password ? null : initial
        const userId = uid()
        db.prepare(`
          INSERT INTO users (id, email, password_hash, name, phone, avatar_color)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(userId, email, hashPassword(initial), name, b.phone || null, '#3F5A8C')
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
      }
      const existing = db.prepare('SELECT * FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
        .get(req.auth.workspaceId, user.id)
      if (existing && existing.status !== 'disabled') throw badRequest('this person is already on the team')

      const memberId = existing ? existing.id : uid()
      if (existing) {
        db.prepare("UPDATE workspace_members SET member_type = 'employee', role_key = ?, status = 'active', phone = ? WHERE id = ?")
          .run(roleKey, b.phone || null, memberId)
      } else {
        db.prepare(`
          INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status, phone, joined_at)
          VALUES (?, ?, ?, 'employee', ?, 'active', ?, ?)
        `).run(memberId, req.auth.workspaceId, user.id, roleKey, b.phone || null, nowIso())
      }
      logActivity(req.auth, {
        kind: 'team.invited', message: `${name} invited as ${roleKey}`,
        ref: { type: 'member', id: memberId },
      })
      const m = db.prepare(MEMBER_COLS.replace('ORDER BY', 'AND wm.id = ? ORDER BY')).get(req.auth.workspaceId, memberId)
      return { member: outMember(m), tempPassword: temp }
    })
    return out
  })

  // ── PATCH /team/:id ──
  app.patch('/team/:id', { preHandler: requirePerm('adm.users') }, async (req) => {
    const m = db.prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!m) throw notFound('team member not found')
    if (m.member_type === 'owner') throw badRequest('the owner membership cannot be edited here')
    const b = req.body || {}
    const roleKey = b.roleKey || b.role || b.role_key
    if (roleKey && !EMP_ROLES.includes(roleKey)) throw badRequest('invalid role')
    if (roleKey) db.prepare('UPDATE workspace_members SET role_key = ? WHERE id = ?').run(roleKey, m.id)
    if (b.status && ['active', 'invited', 'disabled'].includes(b.status)) {
      db.prepare('UPDATE workspace_members SET status = ? WHERE id = ?').run(b.status, m.id)
    }
    if (b.phone != null) db.prepare('UPDATE workspace_members SET phone = ? WHERE id = ?').run(b.phone || null, m.id)
    if (b.name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(b.name, m.user_id)
    const row = db.prepare(MEMBER_COLS.replace('ORDER BY', 'AND wm.id = ? ORDER BY')).get(req.auth.workspaceId, m.id)
    return { member: outMember(row) }
  })

  // ── DELETE /team/:id ── disable membership
  app.delete('/team/:id', { preHandler: requirePerm('adm.users') }, async (req) => {
    const m = db.prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!m) throw notFound('team member not found')
    if (m.member_type === 'owner') throw badRequest('the owner cannot be removed')
    db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE id = ?").run(m.id)
    const u = db.prepare('SELECT name FROM users WHERE id = ?').get(m.user_id)
    logActivity(req.auth, {
      kind: 'team.removed', message: `${u?.name || 'Member'} removed from the team`,
      severity: 'warning', ref: { type: 'member', id: m.id },
    })
    return { ok: true }
  })
}
