// db-check.ts — `npm run db:check`: runs integrity.ts on the database in
// DATABASE_PATH (default data/magazin.db) and lists every inconsistency.
// Exits 1 when it finds one. Read-only; safe to run on a live server's copy.
import { checkIntegrity } from './integrity.ts'

const problems = checkIntegrity(process.argv[2])
for (const p of problems) console.log(`${p.check.padEnd(17)} ${p.ref.padEnd(28)} ${p.detail}  (workspace ${p.workspace.slice(0, 8)})`)
console.log(problems.length ? `\n${problems.length} problem(s)` : 'data OK: stock, orders, invoices, balances, shop credit, tenancy and the fiscal register agree')
process.exit(problems.length ? 1 : 0)
