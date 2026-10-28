// db.ts — SQLite connection + schema bootstrap.
import Database from 'better-sqlite3'
import type { Statement } from 'better-sqlite3'
import type { Row } from './types.ts'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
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

export function migrate() {
  const sql = readFileSync(resolve(__dirname, 'schema.sql'), 'utf8')
  db.exec(sql)
  // Columns added after a database was first created (CREATE TABLE IF NOT EXISTS
  // leaves existing tables alone).
  addColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 0')
  addColumn('workspaces', 'phone', 'TEXT')
  addColumn('workspaces', 'email', 'TEXT')
  addColumn('workspaces', 'invoice_note', 'TEXT')
  addColumn('workspaces', 'country', "TEXT NOT NULL DEFAULT 'XK'")
  addColumn('businesses', 'vat_id', 'TEXT')
  addColumn('workspaces', 'delivery_days', "TEXT NOT NULL DEFAULT '1,2,3,4,5,6'")
  addColumn('workspaces', 'order_cutoff', "TEXT NOT NULL DEFAULT '16:00'")
  addColumn('workspaces', 'min_order', 'REAL NOT NULL DEFAULT 0')
  addColumn('orders', 'delivery_date', 'TEXT')
  addColumn('orders', 'standing_order_id', 'TEXT')
  // Van sales (van.ts): the load an order was sold from.
  addColumn('orders', 'van_load_id', 'TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_ord_van ON orders (van_load_id)')
  addColumn('order_lines', 'list_price', 'REAL')
  addColumn('order_lines', 'discount_pct', 'REAL NOT NULL DEFAULT 0')
  addColumn('order_lines', 'promotion_id', 'TEXT')
  // Tax invoices (fiscal-docs.ts): VAT number next to the NUI, frozen parties, date of supply, seal.
  addColumn('workspaces', 'vat_number', 'TEXT')
  addColumn('workspaces', 'exempt_note', 'TEXT')
  addColumn('businesses', 'vat_number', 'TEXT')
  addColumn('invoices', 'supply_date', 'TEXT')
  addColumn('invoices', 'seller_json', 'TEXT')
  addColumn('invoices', 'buyer_json', 'TEXT')
  addColumn('invoices', 'hash', 'TEXT')
  // Consumer receipts (fiscal-receipts.ts)
  addColumn('businesses', 'kind', "TEXT NOT NULL DEFAULT 'business'")
  addColumn('workspaces', 'fiscal_mode', "TEXT NOT NULL DEFAULT 'off'")
  addColumn('workspaces', 'fiscal_unit', 'TEXT')
  addColumn('workspaces', 'fiscal_pos', 'TEXT')
  addColumn('workspaces', 'fiscal_key', 'TEXT')
  // Returnable crates and kegs (empties.ts)
  addColumn('products', 'returnable', 'INTEGER NOT NULL DEFAULT 0')
  addColumn('products', 'deposit', 'REAL NOT NULL DEFAULT 0')
  // Promotion push (push.ts → announcePromotions): when it was announced to the shops
  addColumn('promotions', 'announced_at', 'TEXT')
  // Returns at delivery (returns.ts): partial credit notes
  addColumn('invoices', 'amount_credited', 'REAL NOT NULL DEFAULT 0')
  addColumn('credit_notes', 'kind', "TEXT NOT NULL DEFAULT 'cancel'")
  // Prices per shop (shop-prices.ts): which shop price set a line
  addColumn('order_lines', 'shop_price_id', 'TEXT')
  // Driver cash (cash.ts): the order a cash payment was taken for at the door
  addColumn('payments', 'order_id', 'TEXT')
  // Undo payment (payments.ts → undoPayment): the row stays, marked undone
  addColumn('payments', 'undone_at', 'TEXT')
  addColumn('payments', 'undone_on', 'TEXT')
  addColumn('payments', 'undone_by', 'TEXT')
  addColumn('payments', 'undo_reason', 'TEXT')
  // Terms and Privacy Policy (routes/legal.ts): the version the Owner accepted
  addColumn('workspaces', 'terms_version', 'TEXT')
  addColumn('workspaces', 'terms_accepted_at', 'TEXT')
  addColumn('workspaces', 'terms_accepted_by', 'TEXT')
  // Subscription billing (billing.ts): the plan of each workspace
  addColumn('workspaces', 'plan_price', 'REAL NOT NULL DEFAULT 0')
  addColumn('workspaces', 'trial_ends_on', 'TEXT')
  addColumn('workspaces', 'paid_until', 'TEXT')
  addColumn('workspaces', 'billing_note', 'TEXT')
  addColumn('workspaces', 'staff_limit', 'INTEGER')
  addColumn('workspace_members', 'zones', 'TEXT')
  // Shop credit (shop-credit.ts) is a new table, shop_credits: schema.sql creates it on old databases too.
  // Corrections of door cash typed by mistake added the kind 'correction'. A CHECK can't
  // be altered in SQLite, so a ledger made before then is rebuilt with every row kept.
  // Undoing a payment made from credit added 'unapplied' the same way.
  const ledger = db.prepare<[], { sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'shop_credits'").get()
  if (ledger && !ledger.sql.includes("'unapplied'")) rebuildShopCredits(sql)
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
  const cols = db.prepare<[], { name: string }>(`PRAGMA table_info(${table})`).all()
  if (!cols.some(c => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`)
}

// Apply the (idempotent) schema on open, so modules that prepare statements at
// import time never see a fresh database without its tables.
migrate()

// Run a function inside a transaction. better-sqlite3 transactions are sync.
export function tx<T>(fn: () => T): T {
  return db.transaction(fn)()
}
