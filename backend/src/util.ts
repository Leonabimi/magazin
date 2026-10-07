// util.ts — shared helpers: ids, money, codes, errors.
import { randomUUID } from 'node:crypto'
import { db } from './db.ts'

export const uid = () => randomUUID()

// Money: round to cents, avoid float drift.
export const money = (n: unknown) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19)
export const today = () => new Date().toISOString().slice(0, 10)
export const addDays = (isoDate: string, days: unknown) => {
  const d = new Date(isoDate + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + Number(days || 0))
  return d.toISOString().slice(0, 10)
}

// Workspace-scoped monotonic counter. Used for human-facing codes.
const nextCounterStmt = db.prepare<[string, string, number], { value: number }>(`
  INSERT INTO counters (workspace_id, name, value) VALUES (?, ?, ?)
  ON CONFLICT (workspace_id, name) DO UPDATE SET value = value + 1
  RETURNING value
`)
export function nextSeq(workspaceId: string, name: string, start = 1): number {
  // First call seeds `start`; subsequent calls increment.
  const row = nextCounterStmt.get(workspaceId, name, start)
  return row!.value
}

export function orderCode(workspaceId: string) {
  return `ORD-${nextSeq(workspaceId, 'order', 30101)}`
}
export function businessCode(workspaceId: string) {
  return `C-${String(nextSeq(workspaceId, 'business', 1)).padStart(3, '0')}`
}
export function invoiceCodeFromOrder(orderCode: string) {
  return `INV-${String(orderCode).replace(/^ORD-/, '')}`
}

// A thrown ApiError becomes a clean JSON error body via the Fastify error hook.
export class ApiError extends Error {
  statusCode: number
  code: string
  details: unknown
  constructor(status: number, code: string, message?: string, details?: unknown) {
    super(message || code)
    this.statusCode = status
    this.code = code
    this.details = details
  }
}
export const badRequest = (m?: string, d?: unknown) => new ApiError(400, 'BAD_REQUEST', m, d)
export const unauthorized = (m = 'authentication required') =>
  new ApiError(401, 'UNAUTHORIZED', m)
export const forbidden = (m = 'permission denied', d?: unknown) =>
  new ApiError(403, 'FORBIDDEN', m, d)
export const notFound = (m = 'not found') => new ApiError(404, 'NOT_FOUND', m)
export const conflict = (code: string | null, m?: string, d?: unknown) => new ApiError(409, code || 'CONFLICT', m, d)
export const unprocessable = (code: string | null, m?: string, d?: unknown) =>
  new ApiError(422, code || 'UNPROCESSABLE', m, d)

export const bool = (v: unknown) => (v ? 1 : 0)

// Coerce SQLite 0/1 integer columns to real booleans on the way out.
export function jsonBools<T extends Record<string, unknown> | undefined>(row: T, keys: string[]): T {
  if (!row) return row
  const r = row as Record<string, unknown>
  for (const k of keys) if (k in r) r[k] = !!r[k]
  return row
}

/** Type guard: is `v` one of `options`? Narrows untrusted input to the allowed values. */
export const oneOf = <const T extends string | number>(options: readonly T[], v: unknown): v is T =>
  (options as readonly unknown[]).includes(v)
