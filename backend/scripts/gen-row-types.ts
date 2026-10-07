// gen-row-types.ts — derive one TypeScript interface per table from schema.sql.
//
//   npm run gen:rows          rewrite src/rows.gen.ts
//
// Column types: TEXT → string, INTEGER/REAL → number. A column is nullable
// unless it is NOT NULL or the PRIMARY KEY. `CHECK (col IN ('a','b'))` becomes
// the literal union 'a' | 'b'. test/rows.test.ts fails if the file is stale.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SCHEMA = fileURLToPath(new URL('../src/schema.sql', import.meta.url))
export const OUT = fileURLToPath(new URL('../src/rows.gen.ts', import.meta.url))

// Interface name per table (singular, and `Member` for the long join-table name).
const NAMES: Record<string, string> = {
  workspaces: 'WorkspaceRow',
  users: 'UserRow',
  workspace_members: 'MemberRow',
  businesses: 'BusinessRow',
  products: 'ProductRow',
  inventory_movements: 'InventoryMovementRow',
  orders: 'OrderRow',
  order_lines: 'OrderLineRow',
  order_events: 'OrderEventRow',
  invoices: 'InvoiceRow',
  payments: 'PaymentRow',
  deliveries: 'DeliveryRow',
  activity_log: 'ActivityRow',
  counters: 'CounterRow',
  idempotency_keys: 'IdempotencyKeyRow',
}

const TS_TYPE: Record<string, string> = { TEXT: 'string', INTEGER: 'number', REAL: 'number', NUMERIC: 'number', BLOB: 'Buffer' }

export function generate(sql: string): string {
  // Strip comments, then walk each CREATE TABLE ( … ); block.
  const clean = sql.replace(/--[^\n]*/g, '')
  const tables = [...clean.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\);/g)]
  const out: string[] = [
    '// rows.gen.ts — GENERATED from schema.sql by scripts/gen-row-types.ts.',
    '// Do not edit by hand: change schema.sql, then run `npm run gen:rows`.',
    '',
  ]
  for (const [, table, body] of tables) {
    const name = NAMES[table]
    if (!name) throw new Error(`gen-row-types: no interface name for table "${table}" — add it to NAMES`)
    // Split on commas that end a column definition (not those inside CHECK (…)).
    const defs: string[] = []
    let depth = 0, cur = ''
    for (const ch of body) {
      if (ch === '(') depth++
      if (ch === ')') depth--
      if (ch === ',' && depth === 0) { defs.push(cur); cur = '' } else cur += ch
    }
    defs.push(cur)

    const fields: string[] = []
    for (const raw of defs) {
      const def = raw.trim().replace(/\s+/g, ' ')
      const m = /^(\w+) (TEXT|INTEGER|REAL|NUMERIC|BLOB)\b(.*)$/.exec(def)
      if (!m) continue // table constraint: UNIQUE (…), PRIMARY KEY (…), FOREIGN KEY …
      const [, col, sqlType, rest] = m
      const enumMatch = new RegExp(`CHECK \\(${col} IN \\(([^)]*)\\)\\)`).exec(rest)
      const tsType = enumMatch
        ? enumMatch[1].split(',').map((v) => v.trim()).join(' | ')
        : TS_TYPE[sqlType]
      const nullable = !/\bNOT NULL\b/.test(rest) && !/\bPRIMARY KEY\b/.test(rest)
      fields.push(`  ${col}: ${tsType}${nullable ? ' | null' : ''}`)
    }
    out.push(`/** Row of \`${table}\`. */`, `export interface ${name} {`, ...fields, '}', '')
  }
  return out.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, generate(readFileSync(SCHEMA, 'utf8')))
  console.log(`wrote ${OUT}`)
}
