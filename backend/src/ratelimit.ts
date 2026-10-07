// ratelimit.ts — slows down password guessing. Failed attempts are counted per
// (IP, key) in memory; after MAX failures inside WINDOW the key is locked
// until the window passes. A success clears the count. One process only —
// enough for the single-server deployment this app ships as.
import { ApiError } from './util.ts'

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = Number(process.env.AUTH_MAX_FAILURES) || 8

const failures = new Map<string, { n: number; first: number }>()

const keyOf = (ip: string, key: string) => `${ip}|${key.toLowerCase()}`

function prune(now: number) {
  if (failures.size < 5000) return
  for (const [k, v] of failures) if (now - v.first > WINDOW_MS) failures.delete(k)
}

/** Throws 429 when this IP has failed too often for this key. */
export function assertNotLocked(ip: string, key: string) {
  const rec = failures.get(keyOf(ip, key))
  if (!rec) return
  const age = Date.now() - rec.first
  if (age > WINDOW_MS) { failures.delete(keyOf(ip, key)); return }
  if (rec.n >= MAX_FAILURES) {
    const mins = Math.ceil((WINDOW_MS - age) / 60000)
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, { retryAfterSeconds: Math.ceil((WINDOW_MS - age) / 1000) })
  }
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
