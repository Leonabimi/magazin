// routes/auth.ts — signup, login, and the /me identity bundle.
import type { FastifyInstance } from 'fastify'
import { db, tx } from '../db.ts'
import {
  uid, nowIso, badRequest, unauthorized, ApiError,
} from '../util.ts'
import {
  hashPassword, verifyPassword, needsRehash, signToken, requireAuth, setPassword, MIN_PASSWORD, SIGNUP_OPEN,
} from '../auth.ts'
import { permsFor, ROLE_NAMES, isRoleKey } from '../permissions.ts'
import type { MemberRow, UserRow } from '../types.ts'
import { logActivity } from '../events.ts'
import { countryOf } from '../countries.ts'
import { forgetDevice, forgetUserDevices, pushPlatforms, registerDevice } from '../push.ts'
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
const workspaceById = db.prepare<[string], { id: string; name: string; address: string | null }>('SELECT * FROM workspaces WHERE id = ?')
const memberById = db.prepare<[string], MemberRow>('SELECT * FROM workspace_members WHERE id = ?')

/** What the app needs to know about the workspace's country (VAT choices, tax id label). */
function countryInfo(workspaceId: string) {
  const c = countryOf(workspaceId)
  return { country: c.code, currency: c.currency, vatRates: c.vatRates, standardVat: c.standardVat, taxIdLabel: c.taxIdLabel }
}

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
    workspace: { id: workspace.id, name: workspace.name, address: workspace.address || '', ...countryInfo(workspace.id) },   // address: where routes start
    role: roleKey,
    roleName: isRoleKey(roleKey) ? ROLE_NAMES[roleKey] : roleKey,
    memberType: member.member_type,
    member_type: member.member_type,
    businessId: member.business_id || null,
    business,
    permissions: perms,
    perms,
    push: pushPlatforms(),   // phone platforms this server can notify (push.ts)
  }
}

// Request bodies (shape only — values are still coerced/checked below).
interface SignupBody { email?: string; password?: string; name?: string; company?: string }
interface LoginBody { email?: string; password?: string; portal?: 'owner' | 'staff' | 'client'; businessId?: string }

const PORTAL_MEMBER_TYPE = { owner: 'owner', staff: 'employee', client: 'client_user' } as const

/** Everything a workspace owns, children before parents. */
function deleteWorkspace(wsId: string) {
  const orders = "SELECT id FROM orders WHERE workspace_id = ?"
  for (const sql of [
    'DELETE FROM payments WHERE workspace_id = ?',
    'DELETE FROM invoices WHERE workspace_id = ?',
    `DELETE FROM deliveries WHERE order_id IN (${orders})`,
    `DELETE FROM order_events WHERE order_id IN (${orders})`,
    `DELETE FROM order_lines WHERE order_id IN (${orders})`,
    'DELETE FROM orders WHERE workspace_id = ?',
    'DELETE FROM inventory_movements WHERE workspace_id = ?',
    'DELETE FROM products WHERE workspace_id = ?',
    'DELETE FROM activity_log WHERE workspace_id = ?',
    'DELETE FROM workspace_members WHERE workspace_id = ?',
    'DELETE FROM businesses WHERE workspace_id = ?',
    'DELETE FROM counters WHERE workspace_id = ?',
    'DELETE FROM idempotency_keys WHERE workspace_id = ?',
    'DELETE FROM workspaces WHERE id = ?',
  ]) db.prepare(sql).run(wsId)
}

/** Strips a login of everything personal and makes it unusable (rows that point at it keep working). */
function anonymiseLogin(userId: string) {
  db.prepare(`
    UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', name = 'Deleted user', phone = NULL,
      avatar_color = NULL, password_hash = '!', token_version = token_version + 1, last_login_at = NULL
    WHERE id = ?
  `).run(userId)
  forgetUserDevices(userId)
}

/** Deletes a login outright, or anonymises it when another workspace's records still point at it. */
function removeLogin(userId: string) {
  try { db.prepare('DELETE FROM users WHERE id = ?').run(userId) }
  catch { anonymiseLogin(userId) }
}

/** An owner login and their new, empty workspace (sign-up and `npm run create-owner`). */
export function createOwnerWorkspace(email: string, password: string, name: string, company: string) {
  return tx(() => {
    const userId = uid()
    db.prepare(`
      INSERT INTO users (id, email, password_hash, name, avatar_color, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, email.toLowerCase(), hashPassword(password), name, AVATAR_COLORS[0], nowIso())
    const workspaceId = uid()
    db.prepare('INSERT INTO workspaces (id, name, owner_user_id) VALUES (?, ?, ?)').run(workspaceId, company, userId)
    const memberId = uid()
    db.prepare(`
      INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status, joined_at)
      VALUES (?, ?, ?, 'owner', 'owner', 'active', ?)
    `).run(memberId, workspaceId, userId, nowIso())
    return { userId, workspaceId, memberId }
  })
}

export default async function authRoutes(app: FastifyInstance) {
  // ── POST /auth/signup ── owner + fresh workspace
  app.post<{ Body: SignupBody }>('/auth/signup', async (req) => {
    const { email, password, name, company } = req.body || {}
    if (!SIGNUP_OPEN) throw new ApiError(403, 'SIGNUP_CLOSED', 'new workspaces are created by whoever runs this server')
    if (!email || !password) throw badRequest('email and password are required')
    if (String(password).length < MIN_PASSWORD) throw badRequest(`password must be at least ${MIN_PASSWORD} characters`)
    if (userByEmail.get(String(email).toLowerCase())) {
      throw badRequest('an account with this email already exists')
    }

    const result = createOwnerWorkspace(String(email), String(password), name || 'Owner', company || 'My Distribution Co.')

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

  // ── POST /push/devices ── this phone wants notifications (push.ts)
  app.post<{ Body: { token?: string; platform?: string; lang?: string } }>('/push/devices', { preHandler: requireAuth }, async (req) => {
    const { token, platform, lang } = req.body ?? {}
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw badRequest('token is required')
    if (platform !== 'android' && platform !== 'ios') throw badRequest('platform must be android or ios')
    registerDevice(req.auth.userId, req.auth.workspaceId, token, platform, String(lang || 'en'))
    return { ok: true, push: pushPlatforms().includes(platform) }
  })
  // ── POST /push/devices/forget ── signing out on this phone
  app.post<{ Body: { token?: string } }>('/push/devices/forget', { preHandler: requireAuth }, async (req) => {
    if (typeof req.body?.token === 'string') forgetDevice(req.body.token, req.auth.userId)
    return { ok: true }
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

  // ── POST /auth/delete-account ── the app-store "delete my account" path.
  // Owner: deletes the whole workspace (everything in it) and their login;
  // they must also type the workspace name. Staff / client: their login is
  // anonymised and every membership disabled. Orders and invoices they handled
  // stay with the supplier as business records, but no longer name them.
  app.post<{ Body: { password?: string; confirm?: string } }>('/auth/delete-account', { preHandler: requireAuth }, async (req) => {
    const { password, confirm } = req.body || {}
    if (!password) throw badRequest('your password is required')
    assertNotLocked(req.ip, `pw:${req.auth.userId}`)
    const user = db.prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?').get(req.auth.userId)
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordFailure(req.ip, `pw:${req.auth.userId}`)
      throw badRequest('password is incorrect')
    }
    clearFailures(req.ip, `pw:${req.auth.userId}`)

    if (req.auth.memberType === 'owner') {
      const ws = db.prepare<[string], { id: string; name: string }>('SELECT id, name FROM workspaces WHERE id = ?').get(req.auth.workspaceId)!
      if (String(confirm || '').trim().toLowerCase() !== ws.name.trim().toLowerCase()) {
        throw badRequest('type the workspace name exactly to confirm')
      }
      tx(() => {
        const members = db.prepare<[string], { user_id: string }>('SELECT user_id FROM workspace_members WHERE workspace_id = ?').all(ws.id)
        deleteWorkspace(ws.id)
        // Logins that belonged only to this workspace go too.
        for (const { user_id } of members) {
          const elsewhere = db.prepare<[string], { c: number }>('SELECT COUNT(*) c FROM workspace_members WHERE user_id = ?').get(user_id)!.c
          if (elsewhere === 0) removeLogin(user_id)
        }
        if (user.id && db.prepare('SELECT 1 FROM users WHERE id = ?').get(user.id)) anonymiseLogin(user.id)
      })
      req.log.warn({ workspace: ws.id }, 'workspace deleted by its owner')
      return { ok: true, deleted: 'workspace' }
    }

    tx(() => {
      logActivity(req.auth, { kind: 'account.deleted', severity: 'warning', message: `${user.name} deleted their login` })
      db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE user_id = ?").run(user.id)
      anonymiseLogin(user.id)
    })
    return { ok: true, deleted: 'login' }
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
