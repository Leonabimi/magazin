// errors.ts — crashes on the server and in the app, kept in one list
// (error_reports) for whoever runs this server, with an email alert.
//
// The same error (same place, same message once numbers and ids are taken out)
// is one row with a count, so a crash loop is one line, not ten thousand. The
// alert goes to ALERT_EMAIL (mail.ts) at most once an hour per error, and at most
// ALERT_MAX_PER_HOUR (10) times an hour in all; reports from apps that aren't
// signed in are kept but never emailed. Nothing leaves this server: the list is
// read in the app by the operators (OPERATOR_EMAILS, routes/ops.ts).
import { createHash } from 'node:crypto'
import { db } from './db.ts'
import { uid, nowIso } from './util.ts'
import { mailEnabled, publicUrl, sendMail } from './mail.ts'

export type ErrorSource = 'server' | 'app'

export interface ErrorInput {
  source: ErrorSource
  message: string
  stack?: string | null
  path?: string | null
  workspaceId?: string | null
  userId?: string | null
  userAgent?: string | null
  version?: string | null
}

export interface ErrorRow {
  id: string; fingerprint: string; source: ErrorSource; message: string; stack: string | null; path: string | null
  workspace_id: string | null; user_id: string | null; user_agent: string | null; version: string | null
  count: number; first_at: string; last_at: string; emailed_at: string | null; resolved_at: string | null
}

const ALERT_EVERY_MS = 60 * 60 * 1000
/** Alert emails the whole server sends per hour, however many different errors there
 *  are: a flood of made-up reports can't use up the email allowance that password
 *  resets and invites need. The rest are still listed on Platform → Errors. */
const ALERTS_PER_HOUR = Number(process.env.ALERT_MAX_PER_HOUR) || 10
/** New kinds of error from apps that aren't signed in, kept per hour. Anyone can send
 *  those (the sign-in screen can crash too), so they are kept but never emailed. */
const ANONYMOUS_NEW_PER_HOUR = 100
const clip = (s: unknown, n: number) => (s == null ? null : String(s).slice(0, n))
const hourAgo = () => new Date(Date.now() - ALERT_EVERY_MS).toISOString().replace('T', ' ').slice(0, 19)

/** What makes two reports "the same error": the message without numbers or
 *  ids, and the first line of the stack that points at code. */
export function fingerprint(source: ErrorSource, message: string, stack?: string | null, path?: string | null): string {
  const norm = (s: string) => s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b[A-Z]{2,4}-\d[\d-]*\b/g, '<code>')
    .replace(/\d+/g, '<n>')
  const frame = String(stack || '').split('\n').map((l) => l.trim()).find((l) => l.startsWith('at ') || l.includes('@')) || ''
  // Bundled file names carry a content hash (index-BcPwydKO.js); a new build is still the same place.
  const where = norm(frame.replace(/-[A-Za-z0-9_]{8}\.js/g, '.js').replace(/:\d+:\d+\)?$/, ''))
  const route = source === 'server' ? norm(String(path || '').split('?')[0]) : ''
  return createHash('sha1').update(`${source}|${norm(message)}|${where}|${route}`).digest('hex')
}

/**
 * Keeps one error and, when it is new or an hour has passed since the last
 * alert about it, emails ALERT_EMAIL. Never throws: reporting an error must not
 * become a second one.
 */
export function recordError(e: ErrorInput, log: { error: (o: object, msg: string) => void } = console): ErrorRow | null {
  try {
    const message = clip(e.message || 'Unknown error', 500)!
    const stack = clip(e.stack, 4000)
    const path = clip(e.path, 300)
    const fp = fingerprint(e.source, message, stack, path)
    const now = nowIso()
    // Ids that no longer exist (a deleted workspace) are dropped rather than refused.
    const ws = e.workspaceId && db.prepare('SELECT 1 FROM workspaces WHERE id = ?').get(e.workspaceId) ? e.workspaceId : null
    const user = e.userId && db.prepare('SELECT 1 FROM users WHERE id = ?').get(e.userId) ? e.userId : null
    const anonymous = e.source === 'app' && !user
    if (anonymous && !db.prepare('SELECT 1 FROM error_reports WHERE fingerprint = ?').get(fp)) {
      const fresh = db.prepare<[string], { c: number }>("SELECT COUNT(*) c FROM error_reports WHERE source = 'app' AND user_id IS NULL AND first_at >= ?").get(hourAgo())!.c
      if (fresh >= ANONYMOUS_NEW_PER_HOUR) return null
    }
    const row = db.prepare<[string, string, string, string, string | null, string | null, string | null, string | null, string | null, string | null, string, string], { id: string }>(`
      INSERT INTO error_reports (id, fingerprint, source, message, stack, path, workspace_id, user_id, user_agent, version, first_at, last_at, count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT (fingerprint) DO UPDATE SET
        count = count + 1, last_at = excluded.last_at, message = excluded.message, stack = excluded.stack,
        path = excluded.path, workspace_id = COALESCE(excluded.workspace_id, workspace_id), user_id = COALESCE(excluded.user_id, user_id),
        user_agent = excluded.user_agent, version = excluded.version, resolved_at = NULL
      RETURNING id
    `).get(uid(), fp, e.source, message, stack, path, ws, user, clip(e.userAgent, 300), clip(e.version, 40), now, now)!
    const saved = db.prepare<[string], ErrorRow>('SELECT * FROM error_reports WHERE id = ?').get(row.id)!
    if (!anonymous) maybeAlert(saved, log)
    return saved
  } catch (err) {
    log.error({ err }, 'could not record an error')
    return null
  }
}
function maybeAlert(r: ErrorRow, log: { error: (o: object, msg: string) => void }) {
  const to = process.env.ALERT_EMAIL
  if (!to || !mailEnabled()) return
  if (r.emailed_at && Date.now() - Date.parse(r.emailed_at.replace(' ', 'T') + 'Z') < ALERT_EVERY_MS) return
  if (db.prepare<[string], { c: number }>('SELECT COUNT(*) c FROM error_reports WHERE emailed_at >= ?').get(hourAgo())!.c >= ALERTS_PER_HOUR) return
  db.prepare('UPDATE error_reports SET emailed_at = ? WHERE id = ?').run(nowIso(), r.id)
  const ws = r.workspace_id ? db.prepare<[string], { name: string }>('SELECT name FROM workspaces WHERE id = ?').get(r.workspace_id)?.name : null
  const lines = [
    `${r.source === 'server' ? 'Server' : 'App'} error${r.count > 1 ? `, seen ${r.count} times since ${r.first_at} UTC` : ''}:`,
    '',
    r.message,
    '',
    r.path ? `Where: ${r.path}` : '',
    ws ? `Company: ${ws}` : '',
    r.version ? `App version: ${r.version}` : '',
    r.user_agent ? `Device: ${r.user_agent}` : '',
    '',
    r.stack || '',
    '',
    `All errors: ${publicUrl()} → sign in → Platform → Errors. You get this email at most once an hour per error.`,
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '')
  const text = lines.join('\n')
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!))
  void sendMail({
    to,
    subject: `Magazin ${r.source} error: ${r.message.slice(0, 80)}`,
    text,
    html: `<pre style="font:13px/1.5 ui-monospace,monospace;white-space:pre-wrap">${esc(text)}</pre>`,
  }, log)
}

/** Deletes errors not seen for 90 days (the Privacy Policy promises it). */
export function pruneErrors(now = new Date()): number {
  const cutoff = new Date(now.getTime() - 90 * 24 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)
  return db.prepare('DELETE FROM error_reports WHERE last_at < ?').run(cutoff).changes
}

/**
 * Crashes outside any request (a timer, a background job) are kept too. A
 * rejected promise is recorded and the server carries on; an uncaught
 * exception leaves the process in an unknown state, so it is recorded and the
 * server exits after a moment (Docker restarts it), giving the alert email time.
 */
export function watchProcess(log: { error: (o: object, msg: string) => void }) {
  process.on('unhandledRejection', (reason) => {
    const e = reason instanceof Error ? reason : new Error(String(reason))
    log.error({ err: e }, 'unhandled rejection')
    recordError({ source: 'server', message: e.message, stack: e.stack, path: 'background' }, log)
  })
  process.on('uncaughtException', (e) => {
    log.error({ err: e }, 'uncaught exception')
    recordError({ source: 'server', message: e.message, stack: e.stack, path: 'background' }, log)
    setTimeout(() => process.exit(1), 3000).unref()
  })
  const prune = () => { try { pruneErrors() } catch { /* next day */ } }
  prune()
  setInterval(prune, 24 * 3600 * 1000).unref()
}
