// routes/team.ts — workspace members (owner + employees).
//
// Who may manage a login: the Owner anyone; anyone else with adm.users only a
// member whose role's permissions they all hold themselves, and only such a role
// may they give (mayManage). So a General Manager adds drivers, but can't create,
// reset, re-role or disable a Finance login, and nobody but the Owner touches the Owner.
import type { FastifyInstance } from 'fastify'
import type { Auth, IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import { uid, nowIso, badRequest, notFound, forbidden, oneOf, conflict, unprocessable } from '../util.ts'
import { requirePerm, setPassword, tempPassword, existingLogin, refuseOperatorEmail, MIN_PASSWORD } from '../auth.ts'
import { newLoginPassword, sendInvite } from '../auth-links.ts'
import { logActivity } from '../events.ts'
import { ROLE_GRANTS, isRoleKey } from '../permissions.ts'
import { cleanZones, parseZones } from '../dispatch.ts'
import { assertStaffRoom } from '../billing.ts'

const EMP_ROLES = ['manager', 'finance', 'warehouse', 'driver']
const ROLE_COLOR = {
  manager: 'linear-gradient(135deg,#3B82F6,#1E3A8A)',
  finance: 'linear-gradient(135deg,#10B981,#065F46)',
  warehouse: 'linear-gradient(135deg,#A855F7,#581C87)',
  driver: 'linear-gradient(135deg,#F59E0B,#92400E)',
}

/** May this person create, change, reset or disable a login with this role (or give it)? */
export function mayManage(auth: Pick<Auth, 'memberType' | 'perms'>, roleKey: unknown): boolean {
  if (auth.memberType === 'owner') return true
  if (!isRoleKey(roleKey) || roleKey === 'owner') return false
  return ROLE_GRANTS[roleKey].every((p) => auth.perms.has(p))
}
const beyondYou = () => forbidden('that role has rights you do not have — ask the owner')
/** The role a member row works with: a shop login is 'client', the owner 'owner'. */
const roleOf = (m: { role_key?: string | null; member_type?: string }) => m.role_key || (m.member_type === 'owner' ? 'owner' : null)

const MEMBER_COLS = `
  SELECT wm.id, wm.user_id, wm.member_type, wm.role_key, wm.status, wm.zones,
         wm.phone AS member_phone, wm.invited_at, wm.joined_at,
         u.name, u.email, u.phone AS user_phone, u.avatar_color
  FROM workspace_members wm JOIN users u ON u.id = wm.user_id
  WHERE wm.workspace_id = ? AND wm.member_type IN ('owner','employee')
  ORDER BY CASE wm.member_type WHEN 'owner' THEN 0 ELSE 1 END, u.name
`

function outMember(m: Row) {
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
    color: ROLE_COLOR[m.role_key as keyof typeof ROLE_COLOR] || null,
    // A driver's delivery zones (shop cities): picked orders there go to them (dispatch.ts).
    zones: m.role_key === 'driver' ? parseZones(m.zones) : [],
  }
}

export default async function teamRoutes(app: FastifyInstance) {
  // ── GET /team ── any staff/owner may see colleague names (dispatch, hand-offs);
  // client-portal users may not.
  app.get('/team', { preHandler: requirePerm('adm.users', 'ord.view', 'log.view') }, async (req) => {
    if (req.auth.memberType === 'client_user') throw forbidden('team is not visible to client accounts')
    const rows = db.prepare(MEMBER_COLS).all(req.auth.workspaceId)
    return { members: rows.map(outMember) }
  })

  // ── POST /team ── invite an employee
  app.post<{ Body: JsonBody }>('/team', { preHandler: requirePerm('adm.users') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const name = String(b.name || '').trim()
    const email = String(b.email || '').trim().toLowerCase()
    const roleKey = b.roleKey || b.role || b.role_key || 'manager'
    if (!name) throw badRequest('name is required')
    if (!email.includes('@')) throw badRequest('a valid email is required')
    if (!oneOf(EMP_ROLES, roleKey)) throw badRequest(`role must be one of ${EMP_ROLES.join(', ')}`)
    if (!mayManage(req.auth, roleKey)) throw beyondYou()
    refuseOperatorEmail(email)
    if (b.password && String(b.password).length < MIN_PASSWORD) throw badRequest(`the password must be at least ${MIN_PASSWORD} characters`)
    // A driver's delivery zones can come with the invite; only the Owner sets them, as in PATCH.
    if (b.zones !== undefined && roleKey !== 'driver') throw badRequest('delivery zones are for drivers')
    if (b.zones !== undefined && req.auth.memberType !== 'owner') throw forbidden('only the owner sets delivery zones')
    const zones = b.zones !== undefined ? JSON.stringify(cleanZones(b.zones)) : null

    const out = tx(() => {
      // An email that already has a login: only this workspace's own member can be
      // (re-)added; a login from anywhere else is refused (EMAIL_IN_USE, auth.ts).
      const existing = existingLogin(req.auth.workspaceId, email)?.member
      if (existing && existing.status !== 'disabled') throw badRequest('this person is already on the team')
      if (existing && !mayManage(req.auth, roleOf(existing))) throw beyondYou()
      assertStaffRoom(req.auth.workspaceId)
      let temp = null
      let invite = false
      let userId = existing?.user_id
      if (!userId) {
        // The admin may set an initial password. Otherwise an invite email when
        // the server sends email, or a temporary password to pass on (auth-links.ts).
        const pw = newLoginPassword(b.password)
        temp = pw.temp
        invite = pw.invite
        userId = uid()
        db.prepare(`
          INSERT INTO users (id, email, password_hash, name, phone, avatar_color)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(userId, email, pw.hash, name, b.phone || null, '#3F5A8C')
      }

      const memberId = existing ? existing.id : uid()
      if (existing) {
        db.prepare("UPDATE workspace_members SET member_type = 'employee', role_key = ?, status = 'active', phone = ?, zones = COALESCE(?, zones) WHERE id = ?")
          .run(roleKey, b.phone || null, zones, memberId)
      } else {
        db.prepare(`
          INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status, phone, joined_at, zones)
          VALUES (?, ?, ?, 'employee', ?, ?, ?, ?, ?)
        `).run(memberId, req.auth.workspaceId, userId, roleKey, invite ? 'invited' : 'active', b.phone || null, invite ? null : nowIso(), zones)
      }
      logActivity(req.auth, {
        kind: 'team.invited', message: `${name} invited as ${roleKey}`,
        ref: { type: 'member', id: memberId },
      })
      const m = db.prepare(MEMBER_COLS.replace('ORDER BY', 'AND wm.id = ? ORDER BY')).get(req.auth.workspaceId, memberId)!
      return { member: outMember(m), tempPassword: temp, invite }
    })
    const emailed = out.invite ? await sendInvite(out.member.id, req.auth.name, req.log) : false
    return { member: out.member, tempPassword: out.tempPassword, invited: out.invite, emailed }
  })

  // ── POST /members/:id/invite ── send the invite email again (a new 7-day link).
  // Staff (Team) and shop logins (Portal logins) alike, while they haven't joined.
  app.post<{ Params: IdParams }>('/members/:id/invite', { preHandler: requirePerm('adm.users', 'ord.approve') }, async (req) => {
    const m = db.prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?').get(req.params.id, req.auth.workspaceId)
    if (!m || m.member_type === 'owner') throw notFound('member not found')
    // Portal logins: whoever may create them (POST /businesses/:id/contacts).
    // Staff: adm.users, and only for a role you may give (mayManage).
    const allowed = req.auth.memberType === 'owner' || (m.member_type === 'client_user'
      ? true
      : req.auth.perms.has('adm.users') && mayManage(req.auth, roleOf(m)))
    if (!allowed) throw beyondYou()
    if (m.status !== 'invited') throw conflict('ALREADY_JOINED', 'this person has already set their password')
    const emailed = await sendInvite(m.id, req.auth.name, req.log)
    if (!emailed) throw unprocessable('MAIL_OFF', 'the email could not be sent: check the server email settings')
    const u = db.prepare('SELECT name, email FROM users WHERE id = ?').get(m.user_id)
    logActivity(req.auth, { kind: 'team.invite_sent', message: `Invite email sent again to ${u?.name || u?.email}`, ref: { type: 'member', id: m.id } })
    return { ok: true }
  })

  // ── POST /members/:id/reset-password ── new temporary password for a staff or
  // client login. Refused when that person also belongs to another workspace:
  // one workspace's admin must never be able to take over a login elsewhere.
  app.post<{ Params: IdParams }>('/members/:id/reset-password', { preHandler: requirePerm('adm.users') }, async (req) => {
    const m = db.prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?').get(req.params.id, req.auth.workspaceId)
    if (!m) throw notFound('member not found')
    if (m.member_type === 'owner') throw forbidden('the owner changes their own password from their account')
    if (!mayManage(req.auth, roleOf(m))) throw beyondYou()
    const elsewhere = db.prepare('SELECT COUNT(*) c FROM workspace_members WHERE user_id = ? AND workspace_id != ?')
      .get(m.user_id, req.auth.workspaceId)!.c
    if (elsewhere > 0) throw forbidden('this login also belongs to another workspace — ask them to change it themselves')
    const temp = tempPassword()
    setPassword(m.user_id, temp)
    const u = db.prepare('SELECT name, email FROM users WHERE id = ?').get(m.user_id)
    logActivity(req.auth, {
      kind: 'team.password_reset', severity: 'warning',
      message: `Password reset for ${u?.name || u?.email}`,
      ref: { type: 'member', id: m.id },
    })
    return { ok: true, email: u?.email, tempPassword: temp }
  })

  // ── PATCH /team/:id ──
  app.patch<{ Params: IdParams; Body: JsonBody }>('/team/:id', { preHandler: requirePerm('adm.users') }, async (req) => {
    const m = db.prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!m) throw notFound('team member not found')
    if (m.member_type === 'owner') throw badRequest('the owner membership cannot be edited here')
    // Only staff are edited here. A shop's login given a staff role would keep its
    // shop scoping but gain staff permissions (approve its own orders, invite people).
    if (m.member_type !== 'employee') throw notFound('team member not found')
    const b: JsonBody = req.body ?? {}
    const roleKey = b.roleKey || b.role || b.role_key
    if (roleKey && !oneOf(EMP_ROLES, roleKey)) throw badRequest('invalid role')
    if (!mayManage(req.auth, roleOf(m)) || (roleKey && !mayManage(req.auth, roleKey))) throw beyondYou()
    // A login is shared between workspaces; one workspace must not rename it for the others.
    if (b.name && db.prepare('SELECT COUNT(*) c FROM workspace_members WHERE user_id = ? AND workspace_id != ?').get(m.user_id, req.auth.workspaceId)!.c > 0) {
      throw forbidden('this login also belongs to another workspace — they change their own name')
    }
    // Zones decide who drives an order, and that is the Owner's call (dispatch.ts).
    if (b.zones !== undefined) {
      if (req.auth.memberType !== 'owner') throw forbidden('only the owner sets delivery zones')
      if ((roleKey || m.role_key) !== 'driver') throw badRequest('delivery zones are for drivers')
    }
    // Turning a disabled login back on takes a place on the plan, like a new invite.
    if (b.status && b.status !== 'disabled' && m.status === 'disabled') assertStaffRoom(req.auth.workspaceId)
    if (roleKey) db.prepare('UPDATE workspace_members SET role_key = ? WHERE id = ?').run(roleKey, m.id)
    if (b.zones !== undefined) db.prepare('UPDATE workspace_members SET zones = ? WHERE id = ?').run(JSON.stringify(cleanZones(b.zones)), m.id)
    if (b.status && oneOf(['active', 'invited', 'disabled'], b.status)) {
      db.prepare('UPDATE workspace_members SET status = ? WHERE id = ?').run(b.status, m.id)
    }
    if (b.phone != null) db.prepare('UPDATE workspace_members SET phone = ? WHERE id = ?').run(b.phone || null, m.id)
    if (b.name && String(b.name).trim()) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(String(b.name).trim().slice(0, 120), m.user_id)
    const row = db.prepare(MEMBER_COLS.replace('ORDER BY', 'AND wm.id = ? ORDER BY')).get(req.auth.workspaceId, m.id)!
    return { member: outMember(row) }
  })

  // ── DELETE /team/:id ── disable membership
  app.delete<{ Params: IdParams }>('/team/:id', { preHandler: requirePerm('adm.users') }, async (req) => {
    const m = db.prepare('SELECT * FROM workspace_members WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!m) throw notFound('team member not found')
    if (m.member_type === 'owner') throw badRequest('the owner cannot be removed')
    if (!mayManage(req.auth, roleOf(m))) throw beyondYou()
    db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE id = ?").run(m.id)
    const u = db.prepare('SELECT name FROM users WHERE id = ?').get(m.user_id)
    logActivity(req.auth, {
      kind: 'team.removed', message: `${u?.name || 'Member'} removed from the team`,
      severity: 'warning', ref: { type: 'member', id: m.id },
    })
    return { ok: true }
  })
}
