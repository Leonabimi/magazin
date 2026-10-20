// routes/ops.ts — for whoever runs this server (OPERATOR_EMAILS): the error
// list (errors.ts). Also POST /errors, where the app reports its own crashes.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { db } from '../db.ts'
import { nowIso, ApiError } from '../util.ts'
import { authenticate, requireOperator } from '../auth.ts'
import { recordError } from '../errors.ts'
import type { ErrorRow } from '../errors.ts'

// The app reports without signing in (the sign-in screen can crash too), so
// each address may send only so many: 30 in 10 minutes.
const WINDOW_MS = 10 * 60 * 1000
const MAX_REPORTS = 30
const sent = new Map<string, { n: number; first: number }>()
function tooMany(ip: string): boolean {
  const now = Date.now()
  if (sent.size > 5000) for (const [k, v] of sent) if (now - v.first > WINDOW_MS) sent.delete(k)
  const r = sent.get(ip)
  if (!r || now - r.first > WINDOW_MS) { sent.set(ip, { n: 1, first: now }); return false }
  return ++r.n > MAX_REPORTS
}

/** The signed-in person, if the request carries a valid token; null otherwise. */
function whoIfSignedIn(req: FastifyRequest): { workspaceId: string; userId: string } | null {
  try { authenticate(req); return { workspaceId: req.auth.workspaceId, userId: req.auth.userId } } catch { return null }
}

interface Report { message?: unknown; stack?: unknown; path?: unknown; version?: unknown }

export default async function opsRoutes(app: FastifyInstance) {
  // ── POST /errors ── the app hit an error (error-report.ts)
  app.post<{ Body: Report }>('/errors', async (req, reply) => {
    if (tooMany(req.ip)) throw new ApiError(429, 'TOO_MANY_REPORTS', 'too many error reports')
    const b = req.body ?? {}
    if (typeof b.message !== 'string' || !b.message.trim()) throw new ApiError(400, 'BAD_REQUEST', 'message is required')
    const who = whoIfSignedIn(req)
    recordError({
      source: 'app',
      message: b.message,
      stack: typeof b.stack === 'string' ? b.stack : null,
      path: typeof b.path === 'string' ? b.path : null,
      version: typeof b.version === 'string' ? b.version : null,
      userAgent: String(req.headers['user-agent'] || ''),
      workspaceId: who?.workspaceId,
      userId: who?.userId,
    }, req.log)
    return reply.code(202).send({ ok: true })
  })

  // ── GET /ops/errors ── open errors, newest first (?all=1: fixed ones too)
  app.get<{ Querystring: { all?: string } }>('/ops/errors', { preHandler: requireOperator }, async (req) => {
    const rows = db.prepare<[], ErrorRow & { workspace_name: string | null; user_email: string | null }>(`
      SELECT e.*, w.name AS workspace_name, u.email AS user_email
      FROM error_reports e LEFT JOIN workspaces w ON w.id = e.workspace_id LEFT JOIN users u ON u.id = e.user_id
      ${req.query.all ? '' : 'WHERE e.resolved_at IS NULL'}
      ORDER BY e.resolved_at IS NOT NULL, e.last_at DESC
      LIMIT 200
    `).all()
    return { errors: rows }
  })

  // ── POST /ops/errors/:id/resolve ── "fixed": hidden until it happens again
  app.post<{ Params: { id: string } }>('/ops/errors/:id/resolve', { preHandler: requireOperator }, async (req) => {
    const r = db.prepare('UPDATE error_reports SET resolved_at = ? WHERE id = ?').run(nowIso(), req.params.id)
    if (!r.changes) throw new ApiError(404, 'NOT_FOUND', 'error not found')
    return { ok: true }
  })
}
