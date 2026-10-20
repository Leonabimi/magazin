// auth-links.ts — one-time links in emails: "Forgot password?" (30 minutes) and
// invites for new staff and shop logins (7 days), which set their own password.
//
// Only a SHA-256 of each link's token is stored (auth_links), so a copy of the
// database can't be used to take over a login. A link works once; asking for a
// new one ends the older ones of the same kind for that login.
import { createHash, randomBytes } from 'node:crypto'
import { db } from './db.ts'
import { uid, nowIso } from './util.ts'
import { hashPassword, tempPassword } from './auth.ts'
import { buttonMail, mailEnabled, publicUrl, sendMail } from './mail.ts'

export type LinkPurpose = 'reset' | 'invite'
export const LINK_MINUTES: Record<LinkPurpose, number> = { reset: 30, invite: 7 * 24 * 60 }

/** A login that has been invited and hasn't set a password yet. Never verifies. */
export const NO_PASSWORD = '!'

export interface LinkRow {
  id: string; token_hash: string; purpose: LinkPurpose; user_id: string; member_id: string | null
  expires_at: string; used_at: string | null; created_at: string
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const isoIn = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString().replace('T', ' ').slice(0, 19)

/** A new link for this login; returns the token that goes in the email. */
export function issueLink(purpose: LinkPurpose, userId: string, memberId: string | null = null): string {
  const token = randomBytes(32).toString('base64url')
  db.prepare('UPDATE auth_links SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL').run(nowIso(), userId, purpose)
  db.prepare('INSERT INTO auth_links (id, token_hash, purpose, user_id, member_id, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(uid(), sha256(token), purpose, userId, memberId, isoIn(LINK_MINUTES[purpose]))
  return token
}

/** The link for this token, if it is unused and not expired. */
export function findLink(token: unknown): LinkRow | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null
  const row = db.prepare<[string], LinkRow>('SELECT * FROM auth_links WHERE token_hash = ?').get(sha256(token))
  if (!row || row.used_at || row.expires_at < nowIso()) return null
  return row
}

export function useLink(id: string) {
  db.prepare('UPDATE auth_links SET used_at = ? WHERE id = ?').run(nowIso(), id)
}

/** The address an email's button opens. The app reads `?link=` on start (screens/set-password.tsx). */
export const linkUrl = (token: string) => `${publicUrl()}/?link=${encodeURIComponent(token)}`

const FOOTER = 'Nëse nuk e keni kërkuar këtë, injorojeni këtë email. · If you did not ask for this, ignore this email.'

export function resetMail(to: string, token: string) {
  return buttonMail(to, 'Magazin: ndrysho fjalëkalimin · reset your password', linkUrl(token), [
    { heading: 'Ndrysho fjalëkalimin', body: 'Dikush (shpresojmë ju) kërkoi një fjalëkalim të ri për Magazin. Lidhja vlen 30 minuta dhe mund të përdoret një herë.', button: 'Vendos fjalëkalim të ri' },
    { heading: 'Reset your password', body: 'Someone (hopefully you) asked for a new Magazin password. The link works for 30 minutes, once.', button: 'Set a new password' },
  ], FOOTER)
}

export function inviteMail(to: string, token: string, name: string, workspace: string, by: string) {
  return buttonMail(to, `Magazin: ${workspace} ju fton · invites you`, linkUrl(token), [
    { heading: `Përshëndetje ${name}`, body: `${by} ju shtoi në ${workspace} në Magazin. Vendosni fjalëkalimin tuaj për të hyrë. Lidhja vlen 7 ditë.`, button: 'Vendos fjalëkalimin' },
    { heading: `Hello ${name}`, body: `${by} added you to ${workspace} on Magazin. Set your password to sign in. The link works for 7 days.`, button: 'Set your password' },
  ], FOOTER)
}

/**
 * The password side of a new login (POST /team, POST /businesses/:id/contacts).
 * With email on and no password typed by the admin: no password yet, and an
 * invite link (sent with sendInvite after the transaction). Otherwise the
 * admin's password or a temporary one to read off the screen, as before email.
 */
export function newLoginPassword(typed: unknown): { hash: string; temp: string | null; invite: boolean } {
  if (typed) return { hash: hashPassword(String(typed)), temp: null, invite: false }
  if (mailEnabled()) return { hash: NO_PASSWORD, temp: null, invite: true }
  const temp = tempPassword()
  return { hash: hashPassword(temp), temp, invite: false }
}

/** Issues an invite link for this membership and emails it. Resolves true when sent. */
export async function sendInvite(memberId: string, by: string, log?: Parameters<typeof sendMail>[1]): Promise<boolean> {
  const m = db.prepare<[string], { user_id: string; email: string; name: string; workspace: string }>(`
    SELECT wm.user_id, u.email, u.name, w.name AS workspace
    FROM workspace_members wm JOIN users u ON u.id = wm.user_id JOIN workspaces w ON w.id = wm.workspace_id
    WHERE wm.id = ?
  `).get(memberId)
  if (!m) return false
  const token = issueLink('invite', m.user_id, memberId)
  return sendMail(inviteMail(m.email, token, m.name, m.workspace, by), log)
}
