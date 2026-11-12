// routes/auth.ts — signup, login, and the /me identity bundle.
import type { FastifyInstance } from 'fastify'
import { db, tx } from '../db.ts'
import {
  uid, nowIso, badRequest, unauthorized, unprocessable, forbidden, ApiError,
} from '../util.ts'
import {
  hashPassword, verifyPasswordAsync, verifyLoginPasswordAsync, needsRehash, signToken, requireAuth, setPassword, MIN_PASSWORD, SIGNUP_OPEN, isOperator, refuseOperatorEmail,
  revokeToken, bearerOf,
} from '../auth.ts'
import { permsFor, ROLE_NAMES, isRoleKey } from '../permissions.ts'
import type { MemberRow, UserRow } from '../types.ts'
import { logActivity } from '../events.ts'
import { countryOf } from '../countries.ts'
import { forgetDevice, forgetUserDevices, pushPlatforms, registerDevice } from '../push.ts'
import { assertNotLocked, clearFailures, lockedFor, recordFailure, MAX_IP_FAILURES } from '../ratelimit.ts'
import { anonymiseLogin, cancelDeletion, deletionOf, requestDeletion } from '../workspace-data.ts'
import { findLink, issueLink, resetMail, useLink } from '../auth-links.ts'
import { mailEnabled, sendMail } from '../mail.ts'
import { acceptTerms, termsOf } from './legal.ts'
import { billingNotice } from '../billing.ts'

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

/** What the app needs to know about the workspace's country (VAT choices, tax id label, its day's time zone). */
function countryInfo(workspaceId: string) {
  const c = countryOf(workspaceId)
  return { country: c.code, currency: c.currency, vatRates: c.vatRates, standardVat: c.standardVat, taxIdLabel: c.taxIdLabel, timeZone: c.timeZone }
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
    operator: member.member_type === 'owner' && isOperator(user.email),   // runs this server: sees Platform (routes/ops.ts)
    // The Owner accepts the Terms and Privacy Policy for the workspace (routes/legal.ts).
    terms: member.member_type === 'owner' ? termsOf(workspace.id) : undefined,
    billing: billingNotice(workspace.id, member.member_type === 'owner'),
    // The Owner asked to delete the workspace: when, and the day it goes (workspace-data.ts).
    deletion: member.member_type === 'owner' ? deletionOf(workspace.id) : undefined,
  }
}

// Request bodies (shape only — values are still coerced/checked below).
interface SignupBody { email?: string; password?: string; name?: string; company?: string; acceptTerms?: boolean }
interface LoginBody { email?: string; password?: string; portal?: 'owner' | 'staff' | 'client'; businessId?: string }

const PORTAL_MEMBER_TYPE = { owner: 'owner', staff: 'employee', client: 'client_user' } as const

/** Reset emails one address may get per 15 minutes, whoever asks: nobody can fill a
 *  person's inbox, or the server's daily email allowance, with them. */
const MAX_RESET_EMAILS = 3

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
    refuseOperatorEmail(String(email))
    if (userByEmail.get(String(email).toLowerCase())) {
      throw badRequest('an account with this email already exists')
    }

    const result = createOwnerWorkspace(String(email), String(password), name || 'Owner', company || 'My Distribution Co.')
    // The sign-up form's "I accept" box (otherwise the app asks on first sign-in).
    if (req.body?.acceptTerms === true) acceptTerms(result.workspaceId, result.userId)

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
    // A flood of guesses with made-up emails stops here, before any password is
    // checked: failures are also counted per address, whatever the email.
    assertNotLocked(req.ip, 'ip:login', MAX_IP_FAILURES)
    assertNotLocked(req.ip, `login:${email}`)
    const user = userByEmail.get(String(email).toLowerCase())
    // Checked before `user` is: an unknown email costs the same hashing as a wrong
    // password. Off the main thread, so sign-ins never hold up anyone else.
    const ok = await verifyLoginPasswordAsync(password, user?.password_hash)
    if (!user || !ok) {
      recordFailure(req.ip, `login:${email}`)
      recordFailure(req.ip, 'ip:login')
      throw unauthorized('invalid email or password')
    }
    // Only this email's count: the address's count keeps a burst of bad tries in view.
    clearFailures(req.ip, `login:${email}`)

    const members = membersForUser.all(user.id)
    if (!members.length) throw unauthorized('this account has no workspace access')

    // Prefer a membership matching the requested portal; otherwise take the first.
    const wanted = portal ? PORTAL_MEMBER_TYPE[portal] : undefined
    const member = members.find((m) => m.member_type === wanted)
      ?? (businessId ? members.find((m) => m.business_id === businessId) : undefined)
      ?? members[0]

    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id)
    // Signing in (with a temporary password, say) accepts any invite that is waiting.
    db.prepare("UPDATE workspace_members SET status = 'active', joined_at = COALESCE(joined_at, ?) WHERE user_id = ? AND status = 'invited'").run(nowIso(), user.id)
    if (needsRehash(user.password_hash)) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id)
    }
    const bundle = meBundle(member)
    return { token: signToken(member), ...bundle }
  })

  // ── POST /auth/forgot ── "Forgot password?": emails a 30-minute link. Always
  // answers the same, so it never tells whether an email has a login.
  app.post<{ Body: { email?: string } }>('/auth/forgot', async (req) => {
    if (!mailEnabled()) throw unprocessable('MAIL_OFF', 'this server does not send email: ask whoever runs it')
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!email.includes('@')) throw badRequest('a valid email is required')
    // Counted like failures, so one address can't be flooded with emails.
    assertNotLocked(req.ip, 'forgot')
    recordFailure(req.ip, 'forgot')
    const user = userByEmail.get(email)
    const perEmail = `forgot:${email}`
    if (user && !user.email.endsWith('@deleted.invalid') && membersForUser.all(user.id).length && !lockedFor('*', perEmail, MAX_RESET_EMAILS)) {
      recordFailure('*', perEmail)
      const token = issueLink('reset', user.id)
      void sendMail(resetMail(user.email, token), req.log)
    }
    return { ok: true }
  })

  // ── GET /auth/link/:token ── what a link from an email opens (set-password screen)
  app.get<{ Params: { token: string } }>('/auth/link/:token', async (req) => {
    assertNotLocked(req.ip, 'link')
    const link = findLink(req.params.token)
    if (!link) { recordFailure(req.ip, 'link'); throw unprocessable('LINK_INVALID', 'this link has expired or was already used') }
    const user = db.prepare<[string], Pick<UserRow, 'name' | 'email'>>('SELECT name, email FROM users WHERE id = ?').get(link.user_id)!
    const ws = link.member_id
      ? db.prepare<[string], { name: string }>('SELECT w.name FROM workspace_members wm JOIN workspaces w ON w.id = wm.workspace_id WHERE wm.id = ?').get(link.member_id)
      : undefined
    return { purpose: link.purpose, name: user.name, email: user.email, workspace: ws?.name || null }
  })

  // ── POST /auth/link/:token ── sets the password and signs in. An invite
  // also makes its membership active.
  app.post<{ Params: { token: string }; Body: { password?: string } }>('/auth/link/:token', async (req) => {
    assertNotLocked(req.ip, 'link')
    const password = String(req.body?.password || '')
    if (password.length < MIN_PASSWORD) throw badRequest(`password must be at least ${MIN_PASSWORD} characters`)
    const member = tx(() => {
      const link = findLink(req.params.token)
      if (!link) { recordFailure(req.ip, 'link'); throw unprocessable('LINK_INVALID', 'this link has expired or was already used') }
      useLink(link.id)
      setPassword(link.user_id, password)
      // Whoever opened the link owns the email, so every invite waiting for it is accepted.
      db.prepare("UPDATE workspace_members SET status = 'active', joined_at = COALESCE(joined_at, ?) WHERE user_id = ? AND status = 'invited'").run(nowIso(), link.user_id)
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), link.user_id)
      const members = membersForUser.all(link.user_id)
      const m = members.find((x) => x.id === link.member_id) ?? members[0]
      if (!m) throw unauthorized('this account has no workspace access')
      const name = db.prepare<[string], { name: string }>('SELECT name FROM users WHERE id = ?').get(link.user_id)!.name
      logActivity(
        { workspaceId: m.workspace_id, userId: link.user_id, name },
        link.purpose === 'invite'
          ? { kind: 'team.joined', message: `${name} joined from the invite email`, severity: 'ok' }
          : { kind: 'account.password_reset_email', message: `${name} set a new password from the reset email` },
      )
      return memberById.get(m.id)!
    })
    return { token: signToken(member), ...meBundle(member) }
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
    if (!user || !(await verifyPasswordAsync(currentPassword, user.password_hash))) {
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
  // Owner: the whole workspace (everything in it) and their login are deleted 30
  // days later (workspace-data.ts), unless they cancel; they must also type the
  // workspace name. Until then it works as before, and its data can be downloaded.
  // Staff / client: their login is anonymised and every membership disabled at
  // once. Orders and invoices they handled stay with the supplier as business
  // records, but no longer name them.
  app.post<{ Body: { password?: string; confirm?: string } }>('/auth/delete-account', { preHandler: requireAuth }, async (req) => {
    const { password, confirm } = req.body || {}
    if (!password) throw badRequest('your password is required')
    assertNotLocked(req.ip, `pw:${req.auth.userId}`)
    const user = db.prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?').get(req.auth.userId)
    if (!user || !(await verifyPasswordAsync(password, user.password_hash))) {
      recordFailure(req.ip, `pw:${req.auth.userId}`)
      throw badRequest('password is incorrect')
    }
    clearFailures(req.ip, `pw:${req.auth.userId}`)

    if (req.auth.memberType === 'owner') {
      const ws = db.prepare<[string], { id: string; name: string }>('SELECT id, name FROM workspaces WHERE id = ?').get(req.auth.workspaceId)!
      if (String(confirm || '').trim().toLowerCase() !== ws.name.trim().toLowerCase()) {
        throw badRequest('type the workspace name exactly to confirm')
      }
      const deletion = requestDeletion(ws.id, user.id)
      logActivity(req.auth, { kind: 'workspace.deletion_requested', severity: 'warning', message: `Deletion of the workspace requested by ${user.name}: it will be deleted on ${deletion.on}` })
      req.log.warn({ workspace: ws.id, on: deletion.on }, 'workspace deletion requested by its owner')
      return { ok: true, deleted: 'scheduled', on: deletion.on }
    }

    tx(() => {
      logActivity(req.auth, { kind: 'account.deleted', severity: 'warning', message: `${user.name} deleted their login` })
      db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE user_id = ?").run(user.id)
      anonymiseLogin(user.id)
    })
    return { ok: true, deleted: 'login' }
  })

  // ── POST /auth/delete-account/cancel ── the Owner keeps the workspace after all.
  // Under /auth/, so it works in a workspace that is read-only for an unpaid invoice.
  app.post('/auth/delete-account/cancel', { preHandler: requireAuth }, async (req) => {
    if (req.auth.memberType !== 'owner') throw forbidden('only the Owner can cancel the deletion')
    if (deletionOf(req.auth.workspaceId)) {
      cancelDeletion(req.auth.workspaceId)
      logActivity(req.auth, { kind: 'workspace.deletion_cancelled', severity: 'ok', message: `Deletion of the workspace cancelled by ${req.auth.name}` })
    }
    return { ok: true, deletion: null }
  })

  // ── POST /auth/logout ── ends this session on the server too: its token is
  // refused from now on (auth.ts → revokeToken). The same answer with or without one.
  app.post('/auth/logout', async (req) => {
    revokeToken(bearerOf(req))
    return { ok: true }
  })

  // ── POST /auth/logout-everywhere ── every device has to sign in again, this one
  // included (a lost phone, a former employee's laptop).
  app.post('/auth/logout-everywhere', { preHandler: requireAuth }, async (req) => {
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(req.auth.userId)
    forgetUserDevices(req.auth.userId)
    logActivity(req.auth, { kind: 'account.signed_out_everywhere', message: `${req.auth.name} signed out on every device` })
    return { ok: true }
  })

  // ── GET /me ──
  app.get('/me', { preHandler: requireAuth }, async (req) => {
    const member = memberById.get(req.auth.memberId)
    if (!member) throw unauthorized('membership not active')
    return meBundle(member)
  })
}

export { meBundle }
