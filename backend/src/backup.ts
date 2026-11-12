// backup.ts — consistent copies of the SQLite database while the server runs
// (SQLite's online backup API, safe with WAL and concurrent writes).
//
//   npm run backup                      one copy into BACKUP_DIR (default ./data/backups)
//   BACKUP_DIR=/data/backups (server)   a copy at start-up and every 24 h, keeping BACKUP_KEEP (14)
//
// A backup that fails is reported like a crash (errors.ts), so the operator gets an
// email instead of finding out on the day a copy is needed. A copy made just before
// an upgrade changes the database is db.ts → copyBeforeUpgrade (pre-upgrade-*.db).
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, DB_PATH } from './db.ts'
import { recordError } from './errors.ts'

const DAY = 24 * 60 * 60 * 1000

export async function backupNow(dir = process.env.BACKUP_DIR || resolve(dirname(DB_PATH), 'backups'), keep = Number(process.env.BACKUP_KEEP) || 14) {
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const file = join(dir, `magazin-${stamp}.db`)
  await db.backup(file)
  // Oldest first by name (the timestamp sorts), drop all but the newest `keep`.
  const old = readdirSync(dir).filter((f) => /^magazin-.*\.db$/.test(f)).sort()
  for (const f of old.slice(0, Math.max(0, old.length - keep))) rmSync(join(dir, f))
  return file
}

/** One scheduled backup: the file written, or null after reporting why it failed. */
export async function runBackup(log: (msg: string) => void, dir?: string): Promise<string | null> {
  try {
    const file = await backupNow(dir)
    log(`backup written: ${file}`)
    return file
  } catch (e) {
    const message = `backup failed: ${(e as Error).message}`
    log(message)
    recordError({ source: 'server', message, stack: (e as Error).stack, path: 'backup' }, { error: () => log(message) })
    return null
  }
}

/** Called by server.ts when BACKUP_DIR is set. */
export function scheduleBackups(log: (msg: string) => void) {
  const run = () => { void runBackup(log) }
  run()
  setInterval(run, DAY).unref()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`backup written: ${await backupNow()}`)
}
