// auth.js — password hashing, JWT, and the request auth/permission guards.
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { db } from './db.js'
import { permsFor } from './permissions.js'
import { unauthorized, forbidden } from './util.js'

const DEFAULT_SECRET = 'magazin-dev-secret-change-me'
export const JWT_SECRET = process.env.JWT_SECRET || DEFAULT_SECRET
const JWT_TTL = process.env.JWT_TTL || '30d'
const JWT_ALG = 'HS256'
const IS_PROD = process.env.NODE_ENV === 'production'

// A weak signing key means anyone can forge a token for any workspace — that is
// the whole tenant boundary. Refuse to run like that in production; shout in dev.
if (JWT_SECRET === DEFAULT_SECRET || JWT_SECRET.length < 32) {
  const msg = 'JWT_SECRET is missing or weak — set a random value of 32+ chars'
  if (IS_PROD) { console.error(`FATAL: ${msg}`); process.exit(1) }
  console.warn(`WARNING: ${msg} (dev only; tokens are forgeable)`)
}

export const hashPassword = (pw) => bcrypt.hashSync(String(pw), 10)
export const verifyPassword = (pw, hash) => bcrypt.compareSync(String(pw), hash || '')

export function signToken(member) {
  return jwt.sign(
    {
      uid: member.user_id,
      wid: member.workspace_id,
      mid: member.id,
      type: member.member_type,
      role: member.role_key,
      bid: member.business_id || null,
    },
    JWT_SECRET,
    { expiresIn: JWT_TTL, algorithm: JWT_ALG },
  )
}

const memberByIdStmt = db.prepare(`
  SELECT wm.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone
  FROM workspace_members wm JOIN users u ON u.id = wm.user_id
  WHERE wm.id = ?
`)

// Fastify preHandler: verifies the bearer token, then re-loads the membership
// from the DB — the token is only trusted to name a membership id; workspace,
// role, business and status all come from the current DB row. Attaches
// req.auth = { userId, workspaceId, memberId, memberType, role, businessId,
// name, email, perms:Set }.
export function authenticate(req) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : null
  if (!token) throw unauthorized()
  let claims
  try {
    claims = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALG] })
  } catch {
    throw unauthorized('invalid or expired token')
  }
  if (!claims || typeof claims.mid !== 'string') throw unauthorized('malformed token')
  const m = memberByIdStmt.get(claims.mid)
  if (!m || m.status === 'disabled') throw unauthorized('membership not active')
  // The token's own workspace claim must still match the membership's workspace
  // (defence in depth against a re-pointed membership row).
  if (claims.wid && claims.wid !== m.workspace_id) throw unauthorized('token/workspace mismatch')
  const role = m.role_key || (m.member_type === 'owner' ? 'owner' : null)
  req.auth = {
    userId: m.user_id,
    workspaceId: m.workspace_id,
    memberId: m.id,
    memberType: m.member_type,
    role,
    businessId: m.business_id || null,
    name: m.user_name,
    email: m.user_email,
    phone: m.user_phone,
    perms: permsFor(role || ''),
  }
}

// Fastify preHandler (async style). Throws ApiError on failure.
export async function requireAuth(req) {
  authenticate(req)
}

// Guard: authenticated, and NOT a client-portal user. Use on workspace-wide
// reads (activity feed, dispatch board, analytics) that must never expose one
// client's activity to another.
export async function requireStaff(req) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') {
    throw forbidden('this resource is not available to client accounts')
  }
}

// Route guard factory: requires the caller to hold at least one of `perms`.
// Owner bypasses every check.
export function requirePerm(...perms) {
  return async function permGuard(req) {
    authenticate(req)
    if (req.auth.memberType === 'owner') return
    const ok = perms.some((p) => req.auth.perms.has(p))
    if (!ok) {
      throw forbidden('permission denied', {
        required_perm: perms,
        current_perms: [...req.auth.perms],
      })
    }
  }
}
