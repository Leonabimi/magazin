// reset-password.ts — server-side recovery for a locked-out login (usually the
// owner, who has nobody above them in the app). Run it where the database is:
//
//   npm run reset-password -- owner@company.com
//   docker exec magazin npm run reset-password -- owner@company.com
//
// Prints a new temporary password; the person changes it after signing in.
import { db } from './db.ts'
import { setPassword, tempPassword } from './auth.ts'

const email = String(process.argv[2] || '').trim().toLowerCase()
if (!email.includes('@')) {
  console.error('usage: npm run reset-password -- someone@company.com')
  process.exit(1)
}
const user = db.prepare<[string], { id: string; name: string }>('SELECT id, name FROM users WHERE email = ?').get(email)
if (!user) {
  console.error(`no login with email ${email}`)
  process.exit(1)
}
const temp = tempPassword()
setPassword(user.id, temp)
console.log(`Password reset for ${user.name} <${email}>`)
console.log(`Temporary password: ${temp}`)
console.log('Every device that was signed in with the old password is signed out.')
console.log('Ask them to change it from their menu after signing in.')
