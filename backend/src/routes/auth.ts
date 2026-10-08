// routes/auth.ts — signup, login, and the /me identity bundle.
import type { FastifyInstance } from 'fastify'
import { db, tx } from '../db.ts'
import {
  uid, nowIso, badRequest, unauthorized,
} from '../util.ts'
import {
  hashPassword, verifyPassword, needsRehash, signToken, requireAuth, setPassword, MIN_PASSWORD,
} from '../auth.ts'
import { permsFor, ROLE_NAMES, isRoleKey } from '../permissions.ts'
import type { MemberRow, UserRow } from '../types.ts'
import { logActivity } from '../events.ts'
import { assertNotLocked, clearFailures, recordFailure } from '../ratelimit.ts'

const AVATAR_COLORS = ['#A8552B', '#3F5A8C', '#5C6B3D', '#7A4A6E', '#2E6B6B', '#B8541C']

const userByEmail = db.prepare<[string], UserRow>('SELECT * FROM users WHERE email = ?')
const membersForUser = db.prepare<[string], MemberRow & { workspace_name: string }>(`
  SELECT wm.*, w.name AS workspace_name
  FROM workspace_members wm JOIN workspaces w ON w.id = wm.workspace_id
  WHERE wm.user_id = ? AND wm.status != 'disabled'
  ORDER BY CASE wm.member_type WHEN 'owner' THEN 0 WHEN 'employee' THEN 1 ELSE 2 END
`)
const businessById = db.prepare('SELECT * FROM businesses WHERE id = ?')
const workspaceById = db.prepare<[string], { id: string; name: string }>('SELECT * FROM workspaces WHERE id = ?')
const memberById = db.prepare<[string], MemberRow>('SELECT * FROM workspace_members WHERE id = ?')

function meBundle(member: MemberRow) {
  const user = db.prepare<[string], Pick<UserRow, 'id' | 'name' | 'email' | 'phone'>>('SELECT id, name, email, phone FROM users WHERE id = ?').get(member.user_id)
  const workspace = workspaceById.get(member.workspace_id)
  if (!user || !workspace) throw unauthorized('membership not active')
  const roleKey = member.role_key || (member.member_type === 'owner' ? 'owner' : null)
  const perms = [...permsFor(roleKey || '')]
  let business: { id: string; name: string; city: string; tier: string; color: string } | null = null
  if (member.business_id) {
    const b = businessById.get(member.business_id)
    if (b) business = { id: b.id, name: b.name, city: b.city, tier: b.tier, color: b.color }
  }
  return {
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone || '' },
    workspace: { id: workspace.id, name: workspace.name },
    role: roleKey,
    roleName: isRoleKey(roleKey) ? ROLE_NAMES[roleKey] : roleKey,
    memberType: member.member_type,
    member_type: member.member_type,
    businessId: member.business_id || null,
    business,
    permissions: perms,
    perms,
  }
}

// Request bodies (shape only — values are still coerced/checked below).
interface SignupBody { email?: string; password?: string; name?: string; company?: string }
interface LoginBody { email?: string; password?: string; portal?: 'owner' | 'staff' | 'client'; businessId?: string }

const PORTAL_MEMBER_TYPE = { owner: 'owner', staff: 'employee', client: 'client_user' } as const

export default async function authRoutes(app: FastifyInstance) {
  // ── POST /auth/signup ── owner + fresh workspace
  app.post<{ Body: SignupBody }>('/auth/signup', async (req) => {
    const { email, password, name, company } = req.body || {}
    if (!email || !password) throw badRequest('email and password are required')
    if (String(password).length < MIN_PASSWORD) throw badRequest(`password must be at least ${MIN_PASSWORD} characters`)
    if (userByEmail.get(String(email).toLowerCase())) {
      throw badRequest('an account with this email already exists')
    }

    const result = tx(() => {
      const userId = uid()
      db.prepare(`
        INSERT INTO users (id, email, password_hash, name, avatar_color, last_login_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        userId, String(email).toLowerCase(), hashPassword(password),
        name || 'Owner', AVATAR_COLORS[0], nowIso(),
      )
      const workspaceId = uid()
      db.prepare('INSERT INTO workspaces (id, name, owner_user_id) VALUES (?, ?, ?)')
        .run(workspaceId, company || 'My Distribution Co.', userId)
      const memberId = uid()
      db.prepare(`
        INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status, joined_at)
        VALUES (?, ?, ?, 'owner', 'owner', 'active', ?)
      `).run(memberId, workspaceId, userId, nowIso())
      return { userId, workspaceId, memberId }
    })

    const member = memberById.get(result.memberId)!
    logActivity(
      { workspaceId: result.workspaceId, userId: result.userId, name: name || 'Owner' },
      { kind: 'workspace.created', message: `Workspace created by ${name || email}`, severity: 'ok' },
    )
    const bundle = meBundle(member)
    return { token: signToken(member), ...bundle }
  })

  // ── POST /auth/login ──
  app.post<{ Body: LoginBody }>('/auth/login', async (req) => {
    const { email, password, portal, businessId } = req.body || {}
    if (!email || !password) throw badRequest('email and password are required')
    assertNotLocked(req.ip, `login:${email}`)
    const user = userByEmail.get(String(email).toLowerCase())
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordFailure(req.ip, `login:${email}`)
      throw unauthorized('invalid email or password')
    }
    clearFailures(req.ip, `login:${email}`)

    const members = membersForUser.all(user.id)
    if (!members.length) throw unauthorized('this account has no workspace access')

    // Prefer a membership matching the requested portal; otherwise take the first.
    const wanted = portal ? PORTAL_MEMBER_TYPE[portal] : undefined
    const member = members.find((m) => m.member_type === wanted)
      ?? (businessId ? members.find((m) => m.business_id === businessId) : undefined)
      ?? members[0]

    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id)
    if (needsRehash(user.password_hash)) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id)
    }
    const bundle = meBundle(member)
    return { token: signToken(member), ...bundle }
  })

  // ── POST /auth/password ── change your own password (needs the current one)
  app.post<{ Body: { currentPassword?: string; newPassword?: string } }>('/auth/password', { preHandler: requireAuth }, async (req) => {
    const { currentPassword, newPassword } = req.body || {}
    if (!currentPassword || !newPassword) throw badRequest('current and new password are required')
    if (String(newPassword).length < MIN_PASSWORD) throw badRequest(`the new password must be at least ${MIN_PASSWORD} characters`)
    if (newPassword === currentPassword) throw badRequest('the new password must be different')
    assertNotLocked(req.ip, `pw:${req.auth.userId}`)
    const user = db.prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?').get(req.auth.userId)
    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      recordFailure(req.ip, `pw:${req.auth.userId}`)
      throw badRequest('current password is incorrect')
    }
    clearFailures(req.ip, `pw:${req.auth.userId}`)
    setPassword(user.id, newPassword)
    logActivity(req.auth, { kind: 'account.password_changed', message: `${user.name} changed their password` })
    // Every other device is now signed out; this one gets a fresh token.
    const member = memberById.get(req.auth.memberId)
    return { ok: true, token: member ? signToken(member) : null }
  })

  // ── POST /auth/logout ── (stateless JWT; client just drops the token)
  app.post('/auth/logout', async () => ({ ok: true }))

  // ── GET /me ──
  app.get('/me', { preHandler: requireAuth }, async (req) => {
    const member = memberById.get(req.auth.memberId)
    if (!member) throw unauthorized('membership not active')
    return meBundle(member)
  })
}

export { meBundle }
