// db.js — SQLite connection + schema bootstrap.
import Database from 'better-sqlite3'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

export const DB_PATH =
  process.env.DATABASE_PATH || resolve(__dirname, '../data/magazin.db')

mkdirSync(dirname(DB_PATH), { recursive: true })

export const db = new Database(DB_PATH)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

export function migrate() {
  const sql = readFileSync(resolve(__dirname, 'schema.sql'), 'utf8')
  db.exec(sql)
  return db
}

// Apply the (idempotent) schema on open, so modules that prepare statements at
// import time never see a fresh database without its tables.
migrate()

// Run a function inside a transaction. better-sqlite3 transactions are sync.
export function tx(fn) {
  return db.transaction(fn)()
}
