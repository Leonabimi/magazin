// workspace-data.ts — a workspace's data as a whole: the full export the Owner can
// download at any time (what the EU Data Act and data portability ask for), and
// deletion, which waits 30 days so a mistake or a stolen password can be undone
// before anything is lost (POST /auth/delete-account; runScheduledDeletions).
import { db, tx } from './db.ts'
import type { Row } from './types.ts'
import { forgetUserDevices } from './push.ts'
import { recordError } from './errors.ts'

export const DELETION_GRACE_DAYS = 30

/** Tables the export leaves out or rebuilds: logins and memberships (exported as
 *  `people`, without secrets), one-time links, push tokens, replay caches, counters,
 *  ended sessions and the operator's error list. */
const LEFT_OUT = new Set(['workspaces', 'users', 'workspace_members', 'auth_links', 'push_devices', 'idempotency_keys', 'counters', 'revoked_tokens', 'error_reports'])
/** Columns no export carries. */
const SECRET = new Set(['password_hash', 'token_hash', 'token_version', 'fiscal_key'])
const clean = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET.has(k))))

/** Rows that belong to a workspace through a parent row rather than a workspace_id. */
const CHILDREN: Record<string, string> = {
  order_lines: 'SELECT c.* FROM order_lines c JOIN orders p ON p.id = c.order_id WHERE p.workspace_id = ?',
  order_events: 'SELECT c.* FROM order_events c JOIN orders p ON p.id = c.order_id WHERE p.workspace_id = ?',
  deliveries: 'SELECT c.* FROM deliveries c JOIN orders p ON p.id = c.order_id WHERE p.workspace_id = ?',
  standing_order_runs: 'SELECT c.* FROM standing_order_runs c JOIN standing_orders p ON p.id = c.standing_order_id WHERE p.workspace_id = ?',
  van_load_lines: 'SELECT c.* FROM van_load_lines c JOIN van_loads p ON p.id = c.load_id WHERE p.workspace_id = ?',
}

/** Everything one workspace holds, as one JSON document (GET /workspace/export):
 *  every table, its invoices and fiscal register included, and its people without
 *  their passwords. Machine-readable, so another system can import it. */
export function exportWorkspace(workspaceId: string) {
  const tables = db.prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name)
  const data: Record<string, Row[]> = {}
  for (const table of tables) {
    if (LEFT_OUT.has(table)) continue
    if (CHILDREN[table]) { data[table] = clean(db.prepare(CHILDREN[table]).all(workspaceId)); continue }
    const cols = db.prepare<[], { name: string }>(`PRAGMA table_info("${table}")`).all().map((c) => c.name)
    if (cols.includes('workspace_id')) data[table] = clean(db.prepare(`SELECT * FROM "${table}" WHERE workspace_id = ? ORDER BY rowid`).all(workspaceId))
  }
  const people = db.prepare(`
    SELECT wm.id, wm.member_type, wm.role_key, wm.business_id, wm.status, wm.zones, wm.invited_at, wm.joined_at,
           u.name, u.email, COALESCE(wm.phone, u.phone) AS phone
    FROM workspace_members wm JOIN users u ON u.id = wm.user_id WHERE wm.workspace_id = ? ORDER BY wm.invited_at
  `).all(workspaceId)
  const workspace = clean([db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId) as Row])[0]
  return { format: 'magazin-export', version: 1, exportedAt: new Date().toISOString(), workspace, people, ...data }
}

/** When the Owner asked to delete it, and the day it goes (UTC), or null. */
export function deletionOf(workspaceId: string): { requestedAt: string; on: string } | null {
  const r = db.prepare<[number, string], { at: string | null; due: string | null }>(
    "SELECT deletion_requested_at AS at, date(deletion_requested_at, '+' || ? || ' days') AS due FROM workspaces WHERE id = ?",
  ).get(DELETION_GRACE_DAYS, workspaceId)
  return r?.at && r.due ? { requestedAt: `${r.at.replace(' ', 'T')}Z`, on: r.due } : null
}

/** Starts the 30 days (a second request keeps the first date). */
export function requestDeletion(workspaceId: string, userId: string) {
  db.prepare("UPDATE workspaces SET deletion_requested_at = datetime('now'), deletion_requested_by = ? WHERE id = ? AND deletion_requested_at IS NULL")
    .run(userId, workspaceId)
  return deletionOf(workspaceId)!
}

export function cancelDeletion(workspaceId: string) {
  db.prepare('UPDATE workspaces SET deletion_requested_at = NULL, deletion_requested_by = NULL WHERE id = ?').run(workspaceId)
}

/** Strips a login of everything personal and makes it unusable (rows that point at it keep working). */
export function anonymiseLogin(userId: string) {
  db.prepare(`
    UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', name = 'Deleted user', phone = NULL,
      avatar_color = NULL, password_hash = '!', token_version = token_version + 1, last_login_at = NULL
    WHERE id = ?
  `).run(userId)
  forgetUserDevices(userId)
}

/** Deletes a login outright, or anonymises it when another workspace's records still point at it. */
function removeLogin(userId: string) {
  // After the workspace row goes the checks wait for the commit, where this one would undo the
  // whole deletion: check it now, so a login still named elsewhere is anonymised instead.
  db.pragma('defer_foreign_keys = OFF')
  try { db.prepare('DELETE FROM users WHERE id = ?').run(userId) }
  catch { anonymiseLogin(userId) }
}

/**
 * Deletes a workspace and everything in it now. Every table that holds its data
 * points at the workspace with ON DELETE CASCADE (or at one of its orders or
 * standing orders), so deleting the workspace row removes all of it, tables added
 * later included. Rows inside it point at each other (a credit note at an invoice,
 * a return at a business), so foreign keys are checked once, at commit. The fiscal
 * register refuses deletes only while its workspace exists. Logins that belonged
 * only to it go too, and the Owner's login is anonymised (and disabled in any other
 * workspace) if it is still there.
 */
export function deleteWorkspaceNow(workspaceId: string) {
  tx(() => {
    const members = db.prepare<[string], { user_id: string }>('SELECT user_id FROM workspace_members WHERE workspace_id = ?').all(workspaceId)
    const owner = db.prepare<[string], { owner_user_id: string | null }>('SELECT owner_user_id FROM workspaces WHERE id = ?').get(workspaceId)?.owner_user_id
    db.pragma('defer_foreign_keys = ON')
    for (const sql of [
      'DELETE FROM counters WHERE workspace_id = ?',
      'DELETE FROM idempotency_keys WHERE workspace_id = ?',
      'DELETE FROM workspaces WHERE id = ?',
    ]) db.prepare(sql).run(workspaceId)
    for (const { user_id } of members) {
      const elsewhere = db.prepare<[string], { c: number }>('SELECT COUNT(*) c FROM workspace_members WHERE user_id = ?').get(user_id)!.c
      if (elsewhere === 0) removeLogin(user_id)
    }
    // The Owner's login stays only when they also work for another company: it can no longer
    // sign in, so that company sees them disabled (and dispatch gives them no deliveries).
    if (owner && db.prepare('SELECT 1 FROM users WHERE id = ?').get(owner)) {
      db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE user_id = ?").run(owner)
      anonymiseLogin(owner)
    }
  })
}

/** Deletes every workspace whose 30 days are over (server.ts, at start-up and hourly). Returns their ids. */
export function runScheduledDeletions(now = new Date()): string[] {
  const cutoff = new Date(now.getTime() - DELETION_GRACE_DAYS * 86_400_000).toISOString().replace('T', ' ').slice(0, 19)
  const due = db.prepare<[string], { id: string }>('SELECT id FROM workspaces WHERE deletion_requested_at IS NOT NULL AND deletion_requested_at <= ?')
    .all(cutoff).map((r) => r.id)
  for (const id of due) deleteWorkspaceNow(id)
  return due
}

export function scheduleDeletions(log: (msg: string) => void) {
  const run = () => {
    try {
      const done = runScheduledDeletions()
      if (done.length) log(`deleted ${done.length} workspace(s) whose ${DELETION_GRACE_DAYS} days were over`)
    } catch (e) {
      // Data kept past the promised day: the operator hears of it like a crash.
      const message = `scheduled workspace deletion failed: ${(e as Error).message}`
      log(message)
      recordError({ source: 'server', message, stack: (e as Error).stack, path: 'deletion' }, { error: () => log(message) })
    }
  }
  run()
  setInterval(run, 60 * 60 * 1000).unref()
}
