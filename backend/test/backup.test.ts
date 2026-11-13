// backup.test.ts — the copies that keep data from being lost (backup.ts, db.ts):
// each scheduled copy is a complete, readable database; only the newest
// BACKUP_KEEP are kept; npm run backup writes one; the server's daily schedule
// writes one at start-up, and a backup that fails is logged and reported to the
// operator instead of crashing; and a consistent copy is taken just before an
// upgrade changes the database (copyBeforeUpgrade).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import { db, migrate, pendingChanges, copyBeforeUpgrade } from '../src/db.ts'
import { backupNow, runBackup, scheduleBackups } from '../src/backup.ts'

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

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })
const schema = readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8')
const count = (sql: string, conn: { prepare: (s: string) => { get: () => unknown } } = db) => (conn.prepare(sql).get() as { c: number }).c

describe('a copy before an upgrade', () => {
  let dir: string
  beforeAll(() => { reseed(); dir = mkdtempSync(join(tmpdir(), 'mz-upgrade-')) })
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); reseed() })

  test('a database that is up to date needs no copy', () => {
    expect(pendingChanges(schema)).toEqual([])
    expect(copyBeforeUpgrade(schema, dir)).toBeNull()
    expect(readdirSync(dir)).toEqual([])
  })

  test('a database the upgrade will change is copied first, every row as it was, then upgraded', () => {
    const orders = count('SELECT COUNT(*) c FROM orders')
    db.exec('ALTER TABLE workspaces DROP COLUMN billing_note')
    db.exec('DROP TABLE revoked_tokens')
    expect(pendingChanges(schema)).toEqual(['table revoked_tokens', 'workspaces.billing_note'])

    process.env.BACKUP_DIR = dir
    try { migrate() } finally { delete process.env.BACKUP_DIR }

    const files = readdirSync(dir)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^pre-upgrade-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.db$/)
    const copy = new Database(join(dir, files[0]), { readonly: true })
    try {
      expect(count('SELECT COUNT(*) c FROM orders', copy)).toBe(orders)
      expect(copy.prepare("SELECT name FROM sqlite_master WHERE name = 'revoked_tokens'").get()).toBeUndefined()
    } finally { copy.close() }
    // …and the upgrade itself went through.
    expect(pendingChanges(schema)).toEqual([])
  })
})

describe('a scheduled backup', () => {
  let dir: string
  beforeAll(() => { reseed(); dir = mkdtempSync(join(tmpdir(), 'mz-backup-')) })
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); reseed() })

  test('that fails is reported to the operator like a crash; one that works is written as before', async () => {
    const blocked = join(dir, 'a-file')
    writeFileSync(blocked, 'not a folder')
    const logs: string[] = []
    expect(await runBackup((m) => logs.push(m), join(blocked, 'backups'))).toBeNull()
    expect(logs[0]).toMatch(/^backup failed: /)
    const row = db.prepare("SELECT source, message FROM error_reports WHERE path = 'backup'").get() as { source: string; message: string } | undefined
    expect(row).toMatchObject({ source: 'server' })
    expect(row!.message).toMatch(/^backup failed: /)

    const file = await runBackup((m) => logs.push(m), join(dir, 'good'))
    expect(file).toMatch(/magazin-.+\.db$/)
    expect(readdirSync(join(dir, 'good'))).toHaveLength(1)
  })
})
