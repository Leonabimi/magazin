// auth.ts — password hashing, JWT, and the request auth/permission guards.
import { argon2, argon2Sync, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import type { FastifyRequest } from 'fastify'
import { db } from './db.ts'
import type { Perm } from './permissions.ts'
import type { MemberRow, UserRow } from './types.ts'
import { permsFor } from './permissions.ts'
import { unauthorized, forbidden, conflict, ApiError } from './util.ts'
import { forgetUserDevices } from './push.ts'
import { isLocked } from './billing.ts'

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
const ARGON2 = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }
const ARGON2_PARAMS = `m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}`
const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '')

type Argon2Params = typeof ARGON2
const argon2id = (pw: unknown, nonce: Buffer, { memory, passes, parallelism, tagLength }: Argon2Params) =>
  argon2Sync('argon2id', { message: String(pw), nonce, memory, passes, parallelism, tagLength })

export function hashPassword(pw: unknown): string {
  const salt = randomBytes(16)
  return `$argon2id$v=19$${ARGON2_PARAMS}$${b64(salt)}$${b64(argon2id(pw, salt, ARGON2))}`
}

/** A stored Argon2id hash taken apart: its salt, the expected hash and the settings it was made with. */
function parseArgon2(hash: string): { salt: Buffer; expected: Buffer; params: Argon2Params } | null {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(hash)
  if (!m) return null
  const expected = Buffer.from(m[5], 'base64')
  return { salt: Buffer.from(m[4], 'base64'), expected, params: { memory: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]), tagLength: expected.length } }
}

export function verifyPassword(pw: unknown, hash: string | null | undefined): boolean {
  if (!hash) return false
  if (hash.startsWith('$2')) return bcrypt.compareSync(String(pw), hash)
  const p = parseArgon2(hash)
  return !!p && timingSafeEqual(argon2id(pw, p.salt, p.params), p.expected)
}

// Sign-in checks run on libuv's thread pool (argon2, not argon2Sync), so a burst of
// them never stops the server answering everyone else. At most HASH_SLOTS run at
// once; the rest wait their turn, and a freed slot passes straight to the next.
const HASH_SLOTS = 2
let hashing = 0
const waiting: (() => void)[] = []
async function inSlot<T>(work: () => Promise<T>): Promise<T> {
  if (hashing < HASH_SLOTS) hashing++
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try { return await work() } finally {
    const next = waiting.shift()
    if (next) next(); else hashing--
  }
}
const argon2idAsync = (pw: unknown, nonce: Buffer, { memory, passes, parallelism, tagLength }: Argon2Params) =>
  inSlot(() => new Promise<Buffer>((resolve, reject) => {
    argon2('argon2id', { message: String(pw), nonce, memory, passes, parallelism, tagLength }, (err, key) => (err ? reject(err) : resolve(key)))
  }))

/** verifyPassword without blocking the server: for the routes anyone can hit (sign-in). */
export async function verifyPasswordAsync(pw: unknown, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false
  if (hash.startsWith('$2')) return bcrypt.compare(String(pw), hash)
  const p = parseArgon2(hash)
  return !!p && timingSafeEqual(await argon2idAsync(pw, p.salt, p.params), p.expected)
}

// A throwaway hash, made once at startup. Signing in with an email that has no
// login still runs one Argon2id check against it, so "no such email" takes as
// long as "wrong password" and the response time doesn't say which emails exist.
const DUMMY_HASH = hashPassword(randomBytes(16).toString('base64'))

/** verifyPassword for a login looked up by email. `hash` is missing when nobody
 *  has that email (or unusable, for a deleted login): the dummy hash is checked
 *  instead and the answer is false, after the same amount of work. */
export function verifyLoginPassword(pw: unknown, hash: string | null | undefined): boolean {
  const real = !!hash && (hash.startsWith('$2') || hash.startsWith('$argon2id$'))
  const ok = verifyPassword(pw, real ? hash : DUMMY_HASH)
  return real && ok
}

/** verifyLoginPassword off the main thread (POST /auth/login). */
export async function verifyLoginPasswordAsync(pw: unknown, hash: string | null | undefined): Promise<boolean> {
  const real = !!hash && (hash.startsWith('$2') || hash.startsWith('$argon2id$'))
  const ok = await verifyPasswordAsync(pw, real ? hash : DUMMY_HASH)
  return real && ok
}

const userByEmailStmt = db.prepare<[string], UserRow>('SELECT * FROM users WHERE email = ?')
const memberOfStmt = db.prepare<[string, string], MemberRow>('SELECT * FROM workspace_members WHERE workspace_id = ? AND user_id = ?')

/**
 * The existing login an invite may attach (POST /team, POST /businesses/:id/contacts),
 * or null when the email is new. A login can be attached only when it is already a
 * member of this workspace, in any status: re-inviting a disabled member re-enables
 * them. Any other login is refused (409 EMAIL_IN_USE). Its password was set outside
 * this workspace, so whoever knows it (another workspace's admin, say) could sign
 * in here with it, or this workspace's admin could sign in to theirs.
 */
export function existingLogin(workspaceId: string, email: string): { user: UserRow; member: MemberRow } | null {
  const user = userByEmailStmt.get(email)
  if (!user) return null
  const member = memberOfStmt.get(workspaceId, user.id)
  if (!member) throw conflict('EMAIL_IN_USE', 'this email already has a Magazin login — use a different email')
  return { user, member }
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
export const needsRehash = (hash: string) => !String(hash).startsWith(`$argon2id$v=19$${ARGON2_PARAMS}$`)

/** JWT payload. Only `mid` is trusted; everything else is re-read from the DB.
 *  `jti` names this one session, so "Sign out" can end it (revokeToken). */
interface Claims { uid: string; wid: string; mid: string; type: string; role: string | null; bid: string | null; tv: number; jti: string; exp: number }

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
    { expiresIn: JWT_TTL, algorithm: JWT_ALG, jwtid: randomUUID() },
  )
}

const revokedStmt = db.prepare<[string], { jti: string }>('SELECT jti FROM revoked_tokens WHERE jti = ?')

/** The bearer token of a request, or null. */
export const bearerOf = (req: FastifyRequest) => {
  const h = req.headers.authorization || ''
  return h.startsWith('Bearer ') ? h.slice(7) : null
}

/** Ends one session on the server (POST /auth/logout): its token is refused from now
 *  on, until it would have expired anyway. Tokens signed before sessions had an id
 *  can't be ended one by one; "sign out everywhere" (token_version) ends those too.
 *  Returns whether a valid token was ended. */
export function revokeToken(token: string | null): boolean {
  if (!token) return false
  let claims: Partial<Claims> | string
  try { claims = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALG] }) as Partial<Claims> | string } catch { return false }
  if (!claims || typeof claims === 'string' || typeof claims.jti !== 'string' || typeof claims.exp !== 'number') return false
  db.prepare('INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)').run(claims.jti, claims.exp)
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(Math.floor(Date.now() / 1000))
  return true
}

/** Writes that still work in a read-only workspace: your own login, phone
 *  notifications, error reports, accepting the terms, the operator's pages. */
const OPEN_WHEN_LOCKED = /^\/(auth\/|push\/|errors|legal\/|ops\/)/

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
  const token = bearerOf(req)
  if (!token) throw unauthorized()
  let claims: Partial<Claims> | string
  try {
    claims = jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALG] }) as Partial<Claims> | string
  } catch {
    throw unauthorized('invalid or expired token')
  }
  if (!claims || typeof claims === 'string' || typeof claims.mid !== 'string') throw unauthorized('malformed token')
  // Signed out on that device (POST /auth/logout).
  if (typeof claims.jti === 'string' && revokedStmt.get(claims.jti)) throw unauthorized('your session was ended — sign in again')
  const m = memberByIdStmt.get(claims.mid)
  if (!m || m.status === 'disabled') throw unauthorized('membership not active')
  // A shop login always belongs to one shop, and every shop-side query filters on
  // it. One without a shop would see every shop's orders, so it is refused instead.
  if (m.member_type === 'client_user' && !m.business_id) throw unauthorized('this shop login has no shop')
  // The token's own workspace claim must still match the membership's workspace
  // (defence in depth against a re-pointed membership row).
  if (claims.wid && claims.wid !== m.workspace_id) throw unauthorized('token/workspace mismatch')
  // A password change or reset, or "sign out everywhere", signs out every device
  // that signed in before it (a lost phone, a former employee's laptop).
  if ((claims.tv ?? 0) !== m.user_tv) {
    throw unauthorized('your session was ended — sign in again')
  }
  // An unpaid subscription 14 days past due makes the workspace read-only
  // (billing.ts): reading works, writing doesn't, except one's own account.
  if (req.method !== 'GET' && req.method !== 'HEAD' && !OPEN_WHEN_LOCKED.test(req.url) && isLocked(m.workspace_id)) {
    throw new ApiError(402, 'SUBSCRIPTION_LOCKED', 'this workspace is read-only until the Magazin invoice is paid')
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

/** Whoever runs this server: the logins named in OPERATOR_EMAILS (comma-separated),
 *  signed in as an Owner. They see Platform (errors, clients and billing). Nobody can
 *  sign up or be invited with such an email (refuseOperatorEmail), so the only way to
 *  have that login is `npm run create-owner` on the server: an email alone proves nothing. */
export function isOperator(email: string | null | undefined): boolean {
  if (!email) return false
  const list = String(process.env.OPERATOR_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return list.includes(email.toLowerCase())
}

// Guard for the operator's routes (routes/ops.ts). Anyone else gets 404, so
// the routes don't show they exist.
export async function requireOperator(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType !== 'owner' || !isOperator(req.auth.email)) throw new ApiError(404, 'NOT_FOUND', 'not found')
}

/** Sign-up and invites (POST /auth/signup, /team, /businesses/:id/contacts) refuse the operators' emails. */
export function refuseOperatorEmail(email: string) {
  if (isOperator(email)) throw forbidden('this email is reserved for whoever runs this server')
}

/**
 * May this login see the business's money: purchase prices, a shop's credit
 * limit, balance, payment terms, shop credit and the supplier's notes about it?
 * The Owner, and staff with fin.view (General Manager, Finance). Not Warehouse or
 * Drivers, and never a shop's login (which has its own, narrower rules).
 */
export const seesMoney = (auth: { memberType: string; perms: ReadonlySet<string> }) =>
  auth.memberType === 'owner' || (auth.memberType !== 'client_user' && auth.perms.has('fin.view'))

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
