// db-view.js — inspect the SQLite database without extra tooling.
//
//   npm run db:tables               list every table + row count
//   npm run db:dump <table> [n]     print the newest n rows of a table (default 20)
//   npm run db:query "SELECT ..."   run any read-only SQL
//   npm run db:watch [table] [sec]  live view — refreshes as rows are added
//
// Examples:
//   npm run db:dump orders 5
//   npm run db:query "SELECT code, stage, total FROM orders ORDER BY placed_at DESC LIMIT 10"
//   npm run db:watch order_events 1
import { db, DB_PATH } from './db.ts'

const [, , cmd, ...rest] = process.argv

const tableNames = () =>
  db.prepare<[], { name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all().map((r) => r.name)

const countOf = (t: string): number => db.prepare<[], { c: number }>(`SELECT COUNT(*) c FROM "${t}"`).get()!.c

// Best-effort "newest first" ordering for a table.
function orderClause(table: string) {
  const cols = db.prepare<[], { name: string }>(`PRAGMA table_info("${table}")`).all().map((c) => c.name)
  for (const c of ['at', 'created_at', 'placed_at', 'invited_at', 'received_on']) {
    if (cols.includes(c)) return `ORDER BY "${c}" DESC`
  }
  return 'ORDER BY rowid DESC'
}

function tables() {
  const names = tableNames()
  console.log(`db: ${DB_PATH}\n`)
  const w = Math.max(...names.map((n) => n.length))
  for (const n of names) console.log(`  ${n.padEnd(w)}  ${String(countOf(n)).padStart(6)}`)
}

function dump(table?: string, n: string | number = 20) {
  if (!table) return console.error('usage: npm run db:dump <table> [rows]')
  if (!tableNames().includes(table)) return console.error(`no such table: ${table}\n  tables: ${tableNames().join(', ')}`)
  const rows = db.prepare(`SELECT * FROM "${table}" ${orderClause(table)} LIMIT ?`).all(Number(n) || 20)
  console.dir(rows, { depth: null, maxArrayLength: null })
  console.log(`\n(${rows.length} of ${countOf(table)} row${countOf(table) === 1 ? '' : 's'}, newest first)`)
}

function query(sql: string) {
  if (!sql) return console.error('usage: npm run db:query "SELECT ..."')
  if (!/^\s*(select|with|pragma|explain)\b/i.test(sql)) {
    return console.error('read-only queries only (SELECT / WITH / PRAGMA / EXPLAIN)')
  }
  const rows = db.prepare(sql).all()
  console.table(rows)
  console.log(`(${rows.length} row${rows.length === 1 ? '' : 's'})`)
}

// Live view: re-reads the file every `sec` seconds and shows which tables grew
// plus the newest rows of `table`. Use it while clicking around the app.
function watch(table = 'activity_log', sec: string | number = 2) {
  if (!tableNames().includes(table)) {
    console.error(`no such table: ${table}\n  tables: ${tableNames().join(', ')}`)
    process.exit(1)
  }
  const interval = Math.max(0.3, Number(sec) || 2) * 1000
  let prev = Object.fromEntries(tableNames().map((t) => [t, countOf(t)]))
  const pickCols = {
    activity_log: ['at', 'actor_name', 'kind', 'severity', 'message'],
    order_events: ['at', 'order_id', 'kind', 'from_stage', 'to_stage'],
    orders: ['placed_at', 'code', 'stage', 'total', 'business_id'],
    order_lines: ['sku', 'name_at_purchase', 'qty', 'unit_price', 'line_total'],
    inventory_movements: ['at', 'kind', 'product_id', 'on_hand_delta', 'reserved_delta'],
    invoices: ['code', 'status', 'total', 'amount_paid', 'due_date'],
    payments: ['received_on', 'method', 'amount', 'reference'],
  }[table]

  const tick = () => {
    const names = tableNames()
    const now = Object.fromEntries(names.map((t) => [t, countOf(t)]))
    console.clear()
    console.log(`db:watch  ${DB_PATH}`)
    console.log(`${new Date().toLocaleTimeString()}   every ${interval / 1000}s   (Ctrl+C to stop)\n`)
    const w = Math.max(...names.map((n) => n.length))
    for (const n of names) {
      const delta = now[n] - prev[n]
      const mark = delta > 0 ? `  ▲ +${delta}` : delta < 0 ? `  ▼ ${delta}` : ''
      console.log(`  ${n.padEnd(w)}  ${String(now[n]).padStart(6)}${mark}`)
    }
    console.log(`\n── newest in ${table} ─────────────────────────────────────────────`)
    const sql = pickCols
      ? `SELECT ${pickCols.map((c) => `"${c}"`).join(', ')} FROM "${table}" ${orderClause(table)} LIMIT 12`
      : `SELECT * FROM "${table}" ${orderClause(table)} LIMIT 12`
    console.table(db.prepare(sql).all())
    prev = now
  }

  tick()
  setInterval(tick, interval)
}

if (cmd === 'tables' || !cmd) tables()
else if (cmd === 'dump') dump(rest[0], rest[1])
else if (cmd === 'query') query(rest.join(' '))
else if (cmd === 'watch') watch(rest[0], rest[1])
else console.error(`unknown command: ${cmd}  (tables | dump | query | watch)`)
