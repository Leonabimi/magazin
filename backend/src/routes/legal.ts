// routes/legal.ts — the public Privacy Policy and Terms pages (legal.ts), and
// the Owner's one-time "I accept" for their workspace.
import type { FastifyInstance } from 'fastify'
import { db } from '../db.ts'
import { nowIso, badRequest, forbidden } from '../util.ts'
import { requireAuth } from '../auth.ts'
import { logActivity } from '../events.ts'
import { LEGAL_VERSION, legalPage } from '../legal.ts'
import type { LegalDoc } from '../legal.ts'

/** What the app needs to know: the current version, and whether this workspace's Owner accepted it. */
export function termsOf(workspaceId: string) {
  const w = db.prepare<[string], { terms_version: string | null; terms_accepted_at: string | null }>('SELECT terms_version, terms_accepted_at FROM workspaces WHERE id = ?').get(workspaceId)
  return { version: LEGAL_VERSION, accepted: w?.terms_version === LEGAL_VERSION, acceptedAt: w?.terms_accepted_at || null }
}

/** Records the Owner's acceptance (also at sign-up, routes/auth.ts). */
export function acceptTerms(workspaceId: string, userId: string) {
  db.prepare('UPDATE workspaces SET terms_version = ?, terms_accepted_at = ?, terms_accepted_by = ? WHERE id = ?')
    .run(LEGAL_VERSION, nowIso(), userId, workspaceId)
}

export default async function legalRoutes(app: FastifyInstance) {
  for (const kind of ['privacy', 'terms'] as LegalDoc[]) {
    app.get<{ Querystring: { lang?: string } }>(`/${kind}`, async (req, reply) => {
      reply.header('cache-control', 'public, max-age=3600').type('text/html; charset=utf-8')
      return legalPage(kind, req.query.lang === 'en' ? 'en' : 'sq')
    })
  }

  // ── POST /legal/accept ── the Owner accepts the current Terms and Privacy Policy
  app.post<{ Body: { version?: string } }>('/legal/accept', { preHandler: requireAuth }, async (req) => {
    if (req.auth.memberType !== 'owner') throw forbidden('only the owner accepts the terms for the company')
    if (req.body?.version !== LEGAL_VERSION) throw badRequest('these terms have changed: reload and read the new version')
    acceptTerms(req.auth.workspaceId, req.auth.userId)
    logActivity(req.auth, { kind: 'workspace.terms_accepted', message: `${req.auth.name} accepted the terms (version ${LEGAL_VERSION})`, severity: 'ok' })
    return termsOf(req.auth.workspaceId)
  })
}
