// backup.test.ts — the database copies (backup.ts): each one is a complete,
// readable database; only the newest BACKUP_KEEP are kept; npm run backup writes
// one; the server's daily schedule writes one at start-up and logs a failure
// instead of crashing.
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, test, expect, afterEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import { backupNow, scheduleBackups } from '../src/backup.ts'
import { db } from '../src/db.ts'

const dirs: string[] = []
const tempDir = () => { const d = mkdtempSync(join(tmpdir(), 'magazin-backup-test-')); dirs.push(d); return d }
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('backups', () => {
  test('a copy is the whole database, readable on its own', async () => {
    const file = await backupNow(tempDir(), 14)
    expect(file).toMatch(/magazin-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.db$/)
    const copy = new Database(file, { readonly: true })
    try {
      const count = (d: { prepare: (s: string) => { get: () => unknown } }) => (d.prepare('SELECT COUNT(*) AS n FROM workspaces').get() as { n: number }).n
      expect(count(copy)).toBe(count(db))
      expect((copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check).toBe('ok')
    } finally { copy.close() }
  })

  test('only the newest BACKUP_KEEP copies stay; other files are left alone', async () => {
    const dir = tempDir()
    for (const day of ['2026-10-01', '2026-10-02', '2026-10-03']) writeFileSync(join(dir, `magazin-${day}T03-00-00.db`), '')
    writeFileSync(join(dir, 'notes.txt'), 'keep me')
    const file = await backupNow(dir, 2)
    expect(readdirSync(dir).sort()).toEqual(['magazin-2026-10-03T03-00-00.db', file.split('/').pop(), 'notes.txt'].sort())
  })

  test('npm run backup: run as a command, it writes one copy and says where', async () => {
    const dir = tempDir()
    const argv = process.argv[1]
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    process.env.BACKUP_DIR = dir
    try {
      process.argv[1] = fileURLToPath(new URL('../src/backup.ts', import.meta.url))
      vi.resetModules()
      await import('../src/backup.ts')
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/^backup written: .*magazin-.*\.db$/))
      expect(readdirSync(dir)).toHaveLength(1)
    } finally {
      process.argv[1] = argv
      delete process.env.BACKUP_DIR
      vi.resetModules()
    }
  })

  test('the server schedule: one copy at start-up, then daily; a failure is logged, not thrown', async () => {
    const dir = tempDir()
    process.env.BACKUP_DIR = dir
    const every = vi.spyOn(globalThis, 'setInterval')
    try {
      const logs: string[] = []
      scheduleBackups((m) => logs.push(m))
      await vi.waitFor(() => expect(logs).toHaveLength(1))
      expect(logs[0]).toMatch(/^backup written: .*magazin-.*\.db$/)
      expect(existsSync(logs[0].replace('backup written: ', ''))).toBe(true)
      expect(every).toHaveBeenCalledWith(expect.any(Function), 24 * 60 * 60 * 1000)

      // A folder that can't be made (a file stands in the way).
      const blocked = join(dir, 'blocked')
      writeFileSync(blocked, '')
      process.env.BACKUP_DIR = join(blocked, 'inside')
      scheduleBackups((m) => logs.push(m))
      await vi.waitFor(() => expect(logs).toHaveLength(2))
      expect(logs[1]).toMatch(/^backup failed: /)
    } finally {
      delete process.env.BACKUP_DIR
      every.mockRestore()
    }
  })
})
