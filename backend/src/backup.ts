// backup.ts — consistent copies of the SQLite database while the server runs
// (SQLite's online backup API, safe with WAL and concurrent writes).
//
//   npm run backup                      one copy into BACKUP_DIR (default ./data/backups)
//   BACKUP_DIR=/data/backups (server)   a copy at start-up and every 24 h, keeping BACKUP_KEEP (14)
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, DB_PATH } from './db.ts'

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

/** Called by server.ts when BACKUP_DIR is set. */
export function scheduleBackups(log: (msg: string) => void) {
  const run = () => backupNow().then((f) => log(`backup written: ${f}`)).catch((e) => log(`backup failed: ${e.message}`))
  run()
  setInterval(run, DAY).unref()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`backup written: ${await backupNow()}`)
}
