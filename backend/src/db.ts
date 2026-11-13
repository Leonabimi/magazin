// db.ts — SQLite connection + schema bootstrap.
import Database from 'better-sqlite3'
import type { Statement } from 'better-sqlite3'
import type { Row } from './types.ts'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

export const DB_PATH =
  process.env.DATABASE_PATH || resolve(__dirname, '../data/magazin.db')

mkdirSync(dirname(DB_PATH), { recursive: true })

// Statements return `Row` unless the call site names a precise row type:
//   db.prepare<[string], UserRow>('SELECT * FROM users WHERE id = ?')
type TypedDatabase = Omit<Database.Database, 'prepare'> & {
  prepare<P extends unknown[] | object = unknown[], R = Row>(sql: string): Statement<P, R>
}

export const db = new Database(DB_PATH) as unknown as TypedDatabase
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

/** Columns added after a table first existed (CREATE TABLE IF NOT EXISTS leaves an
 *  existing table alone): [table, column, declaration]. New ones go at the end. */
export const ADDED_COLUMNS: readonly (readonly [table: string, column: string, decl: string])[] = [
  ['users', 'token_version', 'INTEGER NOT NULL DEFAULT 0'],
  ['workspaces', 'phone', 'TEXT'],
  ['workspaces', 'email', 'TEXT'],
  ['workspaces', 'invoice_note', 'TEXT'],
  ['workspaces', 'country', "TEXT NOT NULL DEFAULT 'XK'"],
  ['businesses', 'vat_id', 'TEXT'],
  ['workspaces', 'delivery_days', "TEXT NOT NULL DEFAULT '1,2,3,4,5,6'"],
  ['workspaces', 'order_cutoff', "TEXT NOT NULL DEFAULT '16:00'"],
  ['workspaces', 'min_order', 'REAL NOT NULL DEFAULT 0'],
  ['orders', 'delivery_date', 'TEXT'],
  ['orders', 'standing_order_id', 'TEXT'],
  // Van sales (van.ts): the load an order was sold from.
  ['orders', 'van_load_id', 'TEXT'],
  ['order_lines', 'list_price', 'REAL'],
  ['order_lines', 'discount_pct', 'REAL NOT NULL DEFAULT 0'],
  ['order_lines', 'promotion_id', 'TEXT'],
  // Tax invoices (fiscal-docs.ts): VAT number next to the NUI, frozen parties, date of supply, seal.
  ['workspaces', 'vat_number', 'TEXT'],
  ['workspaces', 'exempt_note', 'TEXT'],
  ['businesses', 'vat_number', 'TEXT'],
  ['invoices', 'supply_date', 'TEXT'],
  ['invoices', 'seller_json', 'TEXT'],
  ['invoices', 'buyer_json', 'TEXT'],
  ['invoices', 'hash', 'TEXT'],
  // Consumer receipts (fiscal-receipts.ts)
  ['businesses', 'kind', "TEXT NOT NULL DEFAULT 'business'"],
  ['workspaces', 'fiscal_mode', "TEXT NOT NULL DEFAULT 'off'"],
  ['workspaces', 'fiscal_unit', 'TEXT'],
  ['workspaces', 'fiscal_pos', 'TEXT'],
  ['workspaces', 'fiscal_key', 'TEXT'],
  // Returnable crates and kegs (empties.ts)
  ['products', 'returnable', 'INTEGER NOT NULL DEFAULT 0'],
  ['products', 'deposit', 'REAL NOT NULL DEFAULT 0'],
  // Promotion push (push.ts → announcePromotions): when it was announced to the shops
  ['promotions', 'announced_at', 'TEXT'],
  // Returns at delivery (returns.ts): partial credit notes
  ['invoices', 'amount_credited', 'REAL NOT NULL DEFAULT 0'],
  ['credit_notes', 'kind', "TEXT NOT NULL DEFAULT 'cancel'"],
  // Prices per shop (shop-prices.ts): which shop price set a line
  ['order_lines', 'shop_price_id', 'TEXT'],
  // Driver cash (cash.ts): the order a cash payment was taken for at the door
  ['payments', 'order_id', 'TEXT'],
  // Undo payment (payments.ts → undoPayment): the row stays, marked undone
  ['payments', 'undone_at', 'TEXT'],
  ['payments', 'undone_on', 'TEXT'],
  ['payments', 'undone_by', 'TEXT'],
  ['payments', 'undo_reason', 'TEXT'],
  // Terms and Privacy Policy (routes/legal.ts): the version the Owner accepted
  ['workspaces', 'terms_version', 'TEXT'],
  ['workspaces', 'terms_accepted_at', 'TEXT'],
  ['workspaces', 'terms_accepted_by', 'TEXT'],
  // Subscription billing (billing.ts): the plan of each workspace
  ['workspaces', 'plan_price', 'REAL NOT NULL DEFAULT 0'],
  ['workspaces', 'trial_ends_on', 'TEXT'],
  ['workspaces', 'paid_until', 'TEXT'],
  ['workspaces', 'billing_note', 'TEXT'],
  ['workspaces', 'staff_limit', 'INTEGER'],
  ['workspace_members', 'zones', 'TEXT'],
  // Deleting a workspace waits 30 days (workspace-data.ts)
  ['workspaces', 'deletion_requested_at', 'TEXT'],
  ['workspaces', 'deletion_requested_by', 'TEXT'],
]

const tableNames = () => new Set(db.prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name))
const columnsOf = (table: string) => db.prepare<[], { name: string }>(`PRAGMA table_info(${table})`).all().map((c) => c.name)
const ledgerSql = () => db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'shop_credits'").get()?.sql

/** What migrate() would change in this database: tables to create, columns to add, the
 *  shop credit ledger to rebuild. Empty when it is up to date. */
export function pendingChanges(schema: string): string[] {
  const tables = tableNames()
  const out: string[] = []
  for (const m of schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)) if (!tables.has(m[1])) out.push(`table ${m[1]}`)
  for (const [table, column] of ADDED_COLUMNS) if (tables.has(table) && !columnsOf(table).includes(column)) out.push(`${table}.${column}`)
  const ledger = ledgerSql()
  if (ledger && !ledger.includes("'unapplied'")) out.push('shop_credits ledger')
  return out
}

/** A consistent copy of the database just before migrate() changes its structure, next
 *  to the daily backups (pre-upgrade-<time>.db), so a bad upgrade can be undone to the
 *  minute it started rather than to last night's backup. Only on a server that keeps
 *  backups (BACKUP_DIR), and never for a new, empty database. Returns the file or null. */
export function copyBeforeUpgrade(schema: string, dir = process.env.BACKUP_DIR): string | null {
  if (!dir || !tableNames().has('workspaces')) return null
  const pending = pendingChanges(schema)
  if (!pending.length) return null
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `pre-upgrade-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`)
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`)
  console.log(`database copied before the upgrade (${pending.slice(0, 5).join(', ')}${pending.length > 5 ? ', …' : ''}): ${file}`)
  return file
}

export function migrate() {
  const sql = readFileSync(resolve(__dirname, 'schema.sql'), 'utf8')
  copyBeforeUpgrade(sql)
  db.exec(sql)
  for (const [table, column, decl] of ADDED_COLUMNS) addColumn(table, column, decl)
  db.exec('CREATE INDEX IF NOT EXISTS idx_ord_van ON orders (van_load_id)')
  // Shop credit (shop-credit.ts) is a new table, shop_credits: schema.sql creates it on old databases too.
  // Corrections of door cash typed by mistake added the kind 'correction'. A CHECK can't
  // be altered in SQLite, so a ledger made before then is rebuilt with every row kept.
  // Undoing a payment made from credit added 'unapplied' the same way.
  const ledger = ledgerSql()
  if (ledger && !ledger.includes("'unapplied'")) rebuildShopCredits(sql)
  return db
}

/** shop_credits with the current CHECKs: same columns, same rows; triggers and index come back from schema.sql. */
function rebuildShopCredits(schema: string) {
  const create = schema.match(/CREATE TABLE IF NOT EXISTS shop_credits \([\s\S]*?\n\);/)
  if (!create) throw new Error('schema.sql: shop_credits table not found')
  db.transaction(() => {
    db.exec(`
      DROP TRIGGER IF EXISTS shop_credits_no_update;
      DROP TRIGGER IF EXISTS shop_credits_no_delete;
      ALTER TABLE shop_credits RENAME TO shop_credits_old;
      ${create[0]}
      INSERT INTO shop_credits SELECT * FROM shop_credits_old;
      DROP TABLE shop_credits_old;
    `)
    db.exec(schema)
  })()
}

function addColumn(table: string, column: string, decl: string) {
  if (!columnsOf(table).includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`)
}

// Apply the (idempotent) schema on open, so modules that prepare statements at
// import time never see a fresh database without its tables.
migrate()

// Run a function inside a transaction. better-sqlite3 transactions are sync.
export function tx<T>(fn: () => T): T {
  return db.transaction(fn)()
}
