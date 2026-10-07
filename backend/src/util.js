// util.js — shared helpers: ids, money, codes, errors.
import { randomUUID } from 'node:crypto'
import { db } from './db.js'

export const uid = () => randomUUID()

// Money: round to cents, avoid float drift.
export const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19)
export const today = () => new Date().toISOString().slice(0, 10)
export const addDays = (isoDate, days) => {
  const d = new Date(isoDate + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + Number(days || 0))
  return d.toISOString().slice(0, 10)
}

// Workspace-scoped monotonic counter. Used for human-facing codes.
const nextCounterStmt = db.prepare(`
  INSERT INTO counters (workspace_id, name, value) VALUES (?, ?, ?)
  ON CONFLICT (workspace_id, name) DO UPDATE SET value = value + 1
  RETURNING value
`)
export function nextSeq(workspaceId, name, start = 1) {
  // First call seeds `start`; subsequent calls increment.
  const row = nextCounterStmt.get(workspaceId, name, start)
  return row.value
}

export function orderCode(workspaceId) {
  return `ORD-${nextSeq(workspaceId, 'order', 30101)}`
}
export function businessCode(workspaceId) {
  return `C-${String(nextSeq(workspaceId, 'business', 1)).padStart(3, '0')}`
}
export function invoiceCodeFromOrder(orderCode) {
  return `INV-${String(orderCode).replace(/^ORD-/, '')}`
}

// A thrown ApiError becomes a clean JSON error body via the Fastify error hook.
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message || code)
    this.statusCode = status
    this.code = code
    this.details = details
  }
}
export const badRequest = (m, d) => new ApiError(400, 'BAD_REQUEST', m, d)
export const unauthorized = (m = 'authentication required') =>
  new ApiError(401, 'UNAUTHORIZED', m)
export const forbidden = (m = 'permission denied', d) =>
  new ApiError(403, 'FORBIDDEN', m, d)
export const notFound = (m = 'not found') => new ApiError(404, 'NOT_FOUND', m)
export const conflict = (code, m, d) => new ApiError(409, code || 'CONFLICT', m, d)
export const unprocessable = (code, m, d) =>
  new ApiError(422, code || 'UNPROCESSABLE', m, d)

export const bool = (v) => (v ? 1 : 0)

// Coerce SQLite 0/1 integer columns to real booleans on the way out.
export function jsonBools(row, keys) {
  if (!row) return row
  for (const k of keys) if (k in row) row[k] = !!row[k]
  return row
}
