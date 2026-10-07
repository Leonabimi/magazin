// seed.js — prepare the database schema. The app ships with NO demo data:
// real workspaces are created through the UI (owner sign-up) or the end-to-end
// data builder in ../e2e.
//
//   node src/seed.js            create the schema if missing (safe to re-run)
//   node src/seed.js --reset    DROP every table and recreate empty schema
import { db, migrate, DB_PATH } from './db.ts'

const RESET = process.argv.includes('--reset')

if (RESET) {
  const tables = db.prepare<[], { name: string }>(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
  ).all().map((r) => r.name)
  db.pragma('foreign_keys = OFF')
  for (const t of tables) db.exec(`DROP TABLE IF EXISTS "${t}"`)
  db.pragma('foreign_keys = ON')
}

migrate()

const n = db.prepare<unknown[], { c: number }>(`SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).get()!.c
const ws = db.prepare<unknown[], { c: number }>('SELECT COUNT(*) c FROM workspaces').get()!.c
console.log(`${RESET ? 'reset' : 'migrated'} ${DB_PATH}`)
console.log(`  ${n} tables · ${ws} workspace${ws === 1 ? '' : 's'}`)
if (ws === 0) console.log('  empty database — sign up an owner in the app, or run:  cd ../e2e && npm run seed:data')
