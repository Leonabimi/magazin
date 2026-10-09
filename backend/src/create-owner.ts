// create-owner.ts — sets up a new distributor on a server where sign-up is
// closed (production default, see SIGNUP_OPEN in auth.ts): an owner login and
// their empty workspace. Run it where the database is:
//
//   npm run create-owner -- owner@company.com "Agron Shala" "Dardania Pije sh.p.k."
//   docker compose exec app npm run create-owner -- owner@company.com "Name" "Company"
//
// Prints a temporary password; the owner changes it after signing in.
import { migrate, db } from './db.ts'
import { tempPassword } from './auth.ts'
import { createOwnerWorkspace } from './routes/auth.ts'

const [email = '', name = '', company = ''] = process.argv.slice(2).map((s) => s.trim())
if (!email.includes('@') || !name || !company) {
  console.error('usage: npm run create-owner -- owner@company.com "Owner name" "Company name"')
  process.exit(1)
}
migrate()
if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.toLowerCase())) {
  console.error(`a login with ${email} already exists (to recover it: npm run reset-password -- ${email})`)
  process.exit(1)
}
const temp = tempPassword()
createOwnerWorkspace(email, temp, name, company)
console.log(`Workspace "${company}" created for ${name} <${email.toLowerCase()}>`)
console.log(`Temporary password: ${temp}`)
console.log('They sign in as Owner, change the password, then fill in Workspace settings.')
