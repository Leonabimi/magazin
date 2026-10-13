// auth.ts — password hashing, JWT, and the request auth/permission guards.
import * as crypto from 'node:crypto'
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import type { FastifyRequest } from 'fastify'
import { db } from './db.ts'
import type { Perm } from './permissions.ts'
import type { MemberRow, UserRow } from './types.ts'
import { permsFor } from './permissions.ts'
import { unauthorized, forbidden } from './util.ts'
import { forgetUserDevices } from './push.ts'

const DEFAULT_SECRET = 'magazin-dev-secret-change-me'
export const JWT_SECRET = process.env.JWT_SECRET || DEFAULT_SECRET
const JWT_TTL = (process.env.JWT_TTL || '30d') as jwt.SignOptions['expiresIn']
const JWT_ALG = 'HS256'
const IS_PROD = process.env.NODE_ENV === 'production'

// A weak signing key means anyone can forge a token for any workspace — that is
// the whole tenant boundary. Refuse to run like that in production; shout in dev.
if (JWT_SECRET === DEFAULT_SECRET || JWT_SECRET.length < 32) {
  const msg = 'JWT_SECRET is missing or weak — set a random value of 32+ chars'
  if (IS_PROD) { console.error(`FATAL: ${msg}`); process.exit(1) }
  console.warn(`WARNING: ${msg} (dev only; tokens are forgeable)`)
}

// Passwords are hashed with Argon2id (node:crypto) at the OWASP minimums —
// 19 MiB memory, 2 passes, parallelism 1 — and stored as a PHC string:
//   $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
// Accounts created before the switch still have bcrypt hashes; those verify
// through bcryptjs and are re-hashed on the next successful login.
//
// crypto.argon2Sync only exists from Node 24.7. A named import of it makes the
// whole server fail to start on older Node ("server is not reachable" in the
// app), so it is looked up at runtime: without it new passwords are hashed
// with bcrypt, and they move to Argon2id on the first login after an upgrade.
const ARGON2 = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }
const ARGON2_PARAMS = `m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}`
const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '')

type Argon2Params = typeof ARGON2
type Argon2Sync = (algorithm: 'argon2id', p: Argon2Params & { message: string; nonce: Buffer }) => Buffer
const argon2Sync = (crypto as unknown as { argon2Sync?: Argon2Sync }).argon2Sync
export const HAS_ARGON2 = typeof argon2Sync === 'function'
if (!HAS_ARGON2) {
  console.warn(`WARNING: Node ${process.versions.node} has no Argon2id (needs 24.7+); hashing passwords with bcrypt until Node is upgraded`)
}
const argon2id = (pw: unknown, nonce: Buffer, { memory, passes, parallelism, tagLength }: Argon2Params) =>
  argon2Sync!('argon2id', { message: String(pw), nonce, memory, passes, parallelism, tagLength })

export function hashPassword(pw: unknown): string {
  if (!HAS_ARGON2) return bcrypt.hashSync(String(pw), 10)
  const salt = randomBytes(16)
  return `$argon2id$v=19$${ARGON2_PARAMS}$${b64(salt)}$${b64(argon2id(pw, salt, ARGON2))}`
}

export function verifyPassword(pw: unknown, hash: string | null | undefined): boolean {
  if (!hash) return false
  if (hash.startsWith('$2')) return bcrypt.compareSync(String(pw), hash)
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(hash)
  if (!m || !HAS_ARGON2) return false
  const expected = Buffer.from(m[5], 'base64')
  const actual = argon2id(pw, Buffer.from(m[4], 'base64'), {
    memory: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]), tagLength: expected.length,
  })
  return timingSafeEqual(actual, expected)
}

export const MIN_PASSWORD = 8

/** Can anyone create a workspace from the sign-in screen? SIGNUP=open|closed;
 *  production servers default to closed (owners are created with
 *  `npm run create-owner`), development to open. */
export const SIGNUP_OPEN = process.env.SIGNUP ? process.env.SIGNUP === 'open' : process.env.NODE_ENV !== 'production'

// Temporary passwords are read off a screen and typed on a phone, so they are
// words + digits rather than base64 — but drawn from a CSPRNG (~9M combinations,
// on top of the login rate limit), and the person changes it after signing in.
const TEMP_WORDS = [
  'amber', 'basil', 'cedar', 'delta', 'ember', 'flint', 'grove', 'harbor',
  'iris', 'juniper', 'kelp', 'lemon', 'maple', 'nectar', 'olive', 'pepper',
  'quartz', 'river', 'sage', 'thyme', 'umber', 'violet', 'willow', 'yarrow',
  'acorn', 'birch', 'clove', 'dune', 'fern', 'ginger', 'hazel', 'linen',
]
export function tempPassword(): string {
  const w = () => TEMP_WORDS[randomInt(TEMP_WORDS.length)]
  return `${w()}-${w()}-${randomInt(1000, 10000)}`
}

/** Stores a new password and ends every session issued before it (bumps token_version). */
export function setPassword(userId: string, pw: string): void {
  db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?')
    .run(hashPassword(pw), userId)
  forgetUserDevices(userId) // signed-out phones stop getting notifications; the current one registers again
}

/** True when a stored hash should be upgraded to the current Argon2id settings. */
export const needsRehash = (hash: string) => HAS_ARGON2 && !String(hash).startsWith(`$argon2id$v=19$${ARGON2_PARAMS}$`)

/** JWT payload. Only `mid` is trusted; everything else is re-read from the DB. */
interface Claims { uid: string; wid: string; mid: string; type: string; role: string | null; bid: string | null; tv: number }

const tokenVersionStmt = db.prepare<[string], { token_version: number }>('SELECT token_version FROM users WHERE id = ?')

export function signToken(member: MemberRow): string {
  return jwt.sign(
    {
      uid: member.user_id,
      wid: member.workspace_id,
      mid: member.id,
      type: member.member_type,
      role: member.role_key,
      bid: member.business_id || null,
      tv: tokenVersionStmt.get(member.user_id)?.token_version ?? 0,
    },
    JWT_SECRET,
    { expiresIn: JWT_TTL, algorithm: JWT_ALG },
  )
}

type MemberWithUser = MemberRow & {
  user_name: UserRow['name']; user_email: UserRow['email']; user_phone: UserRow['phone']; user_tv: UserRow['token_version']
}
const memberByIdStmt = db.prepare<[string], MemberWithUser>(`
  SELECT wm.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone, u.token_version AS user_tv
  FROM workspace_members wm JOIN users u ON u.id = wm.user_id
  WHERE wm.id = ?
`)

// Fastify preHandler: verifies the bearer token, then re-loads the membership
// from the DB — the token is only trusted to name a membership id; workspace,
// role, business and status all come from the current DB row. Attaches
// req.auth = { userId, workspaceId, memberId, memberType, role, businessId,
// name, email, perms:Set }.
export function authenticate(req: FastifyRequest): void {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : null
  if (!token) throw unauthorized()
  let claims: Partial<Claims> | string
  try {
    claims = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALG] }) as Partial<Claims> | string
  } catch {
    throw unauthorized('invalid or expired token')
  }
  if (!claims || typeof claims === 'string' || typeof claims.mid !== 'string') throw unauthorized('malformed token')
  const m = memberByIdStmt.get(claims.mid)
  if (!m || m.status === 'disabled') throw unauthorized('membership not active')
  // The token's own workspace claim must still match the membership's workspace
  // (defence in depth against a re-pointed membership row).
  if (claims.wid && claims.wid !== m.workspace_id) throw unauthorized('token/workspace mismatch')
  // A password change or reset signs out every device that signed in before it
  // (a lost phone, a former employee's laptop).
  if ((claims.tv ?? 0) !== m.user_tv) {
    throw unauthorized('your password was changed — sign in again')
  }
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
export async function requireAuth(req: FastifyRequest) {
  authenticate(req)
}

// Guard: authenticated, and NOT a client-portal user. Use on workspace-wide
// reads (activity feed, dispatch board, analytics) that must never expose one
// client's activity to another.
export async function requireStaff(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') {
    throw forbidden('this resource is not available to client accounts')
  }
}

// Route guard factory: requires the caller to hold at least one of `perms`.
// Owner bypasses every check.
export function requirePerm(...perms: Perm[]) {
  return async function permGuard(req: FastifyRequest) {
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
