// ratelimit.ts — slows down password guessing. Failed attempts are counted per
// (IP, key) in memory; after a key's maximum inside WINDOW the key is locked
// until the window passes. A success clears the count. One process only —
// enough for the single-server deployment this app ships as.
import { ApiError } from './util.ts'

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = Number(process.env.AUTH_MAX_FAILURES) || 8
/** Failed sign-ins from one address whatever the email: a flood of guesses with
 *  made-up emails stops before any password is checked, since each check costs
 *  real CPU (auth.ts). An office sharing one address stays far below it. */
export const MAX_IP_FAILURES = Number(process.env.AUTH_MAX_IP_FAILURES) || 30

const failures = new Map<string, { n: number; first: number }>()

const keyOf = (ip: string, key: string) => `${ip}|${key.toLowerCase()}`

function prune(now: number) {
  if (failures.size < 5000) return
  for (const [k, v] of failures) if (now - v.first > WINDOW_MS) failures.delete(k)
}

/** Seconds until this IP may try this key again, or 0 when it may now. */
export function lockedFor(ip: string, key: string, max = MAX_FAILURES): number {
  const rec = failures.get(keyOf(ip, key))
  if (!rec) return 0
  const age = Date.now() - rec.first
  if (age > WINDOW_MS) { failures.delete(keyOf(ip, key)); return 0 }
  return rec.n >= max ? Math.ceil((WINDOW_MS - age) / 1000) : 0
}

/** Throws 429 when this IP has failed too often for this key. */
export function assertNotLocked(ip: string, key: string, max = MAX_FAILURES) {
  const seconds = lockedFor(ip, key, max)
  if (!seconds) return
  const mins = Math.ceil(seconds / 60)
  throw new ApiError(429, 'TOO_MANY_ATTEMPTS', `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, { retryAfterSeconds: seconds })
}

export function recordFailure(ip: string, key: string) {
  const now = Date.now()
  prune(now)
  const k = keyOf(ip, key)
  const rec = failures.get(k)
  if (!rec || now - rec.first > WINDOW_MS) failures.set(k, { n: 1, first: now })
  else rec.n++
}

export function clearFailures(ip: string, key: string) { failures.delete(keyOf(ip, key)) }
