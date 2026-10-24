// backup.test.ts — the copies that keep data from being lost: a consistent copy of
// the database just before an upgrade changes it (db.ts → copyBeforeUpgrade), and a
// scheduled backup that fails is reported to the operator (backup.ts → runBackup).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import { db, migrate, pendingChanges, copyBeforeUpgrade } from '../src/db.ts'
import { runBackup } from '../src/backup.ts'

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
