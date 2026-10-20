// mail.ts — email out: password-reset and invite links (auth-links.ts), later alerts.
//
// Off until configured. The app then keeps temporary passwords (Team, Portal
// logins) and the sign-in screen's "ask your manager" help:
//   SMTP_URL    smtps://user:password@smtp-relay.brevo.com:465   (or smtp://…:587, STARTTLS)
//   MAIL_FROM   Magazin <no-reply@yourcompany.com>
//   PUBLIC_URL  https://app.yourcompany.com   (where the links in emails open)
// MAIL_TRANSPORT=memory keeps messages in `outbox` instead of sending (tests).
import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'

export interface Mail { to: string; subject: string; text: string; html: string }

/** Messages "sent" while MAIL_TRANSPORT=memory, newest last. */
export const outbox: Mail[] = []

const memory = () => process.env.MAIL_TRANSPORT === 'memory'

export const mailEnabled = () => memory() || !!(process.env.SMTP_URL && process.env.MAIL_FROM && process.env.PUBLIC_URL)

/** Where links in emails point: PUBLIC_URL without a trailing slash. */
export const publicUrl = () => String(process.env.PUBLIC_URL || 'http://localhost:5173').replace(/\/+$/, '')

let transport: Transporter | null = null
let transportFor = ''
function smtp(): Transporter {
  const url = String(process.env.SMTP_URL)
  if (!transport || transportFor !== url) { transport = nodemailer.createTransport(url); transportFor = url }
  return transport
}

/** Sends one email. Never throws: a mail server that is down is logged, and the
 *  caller's work (a reset link, an invite) still stands. Resolves true when sent. */
export async function sendMail(mail: Mail, log: { error: (o: object, msg: string) => void } = console): Promise<boolean> {
  if (!mailEnabled()) return false
  if (memory()) { outbox.push(mail); return true }
  try {
    await smtp().sendMail({ from: process.env.MAIL_FROM, ...mail })
    return true
  } catch (err) {
    log.error({ err, to: mail.to, subject: mail.subject }, 'email not sent')
    return false
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/**
 * An email with one button, in Albanian first and then English (we don't know
 * which language the reader uses before they sign in). Each part is
 * { heading, body, button } for that language.
 */
export function buttonMail(to: string, subject: string, link: string, parts: { heading: string; body: string; button: string }[], footer: string): Mail {
  const text = [
    ...parts.flatMap((p) => [p.heading, '', p.body, '', `${p.button}: ${link}`, '', '———', '']),
    footer,
  ].join('\n')
  const block = (p: { heading: string; body: string; button: string }) => `
    <h2 style="font:600 18px system-ui,sans-serif;margin:0 0 10px">${esc(p.heading)}</h2>
    <p style="font:15px/1.5 system-ui,sans-serif;margin:0 0 18px;color:#333">${esc(p.body)}</p>
    <p style="margin:0 0 26px"><a href="${esc(link)}" style="display:inline-block;background:#2563EB;color:#fff;text-decoration:none;font:600 15px system-ui,sans-serif;padding:12px 20px;border-radius:8px">${esc(p.button)}</a></p>`
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f5f4">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
    <div style="font:700 16px system-ui,sans-serif;margin-bottom:22px">Magazin</div>
    ${parts.map(block).join('<hr style="border:0;border-top:1px solid #e7e5e4;margin:0 0 26px">')}
    <p style="font:12px/1.5 system-ui,sans-serif;color:#78716c;margin:0;word-break:break-all">${esc(link)}</p>
    <p style="font:12px/1.5 system-ui,sans-serif;color:#78716c;margin:12px 0 0">${esc(footer)}</p>
  </div></body></html>`
  return { to, subject, text, html }
}
