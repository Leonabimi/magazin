// flow/mail-sink.mjs — a tiny SMTP server for the full-flow run: the API sends
// its invite and "Forgot password?" emails here, and the tests read them back.
// It also keeps the push notifications push-sink.mjs records.
//
//   node flow/mail-sink.mjs              SMTP on 2526, HTTP on 2527
//   GET  http://127.0.0.1:2527/mails     every message received, oldest first
//   POST http://127.0.0.1:2527/push      a push notification the API sent (push-sink.mjs)
//   GET  http://127.0.0.1:2527/pushes    every push notification, oldest first
//   GET  http://127.0.0.1:2527/health    200 when up
//
// Plain SMTP without STARTTLS (nodemailer then sends in the clear, which is
// fine on 127.0.0.1). Messages stay in memory for the life of the process.
import { createServer } from 'node:net'
import { createServer as createHttp } from 'node:http'

const SMTP_PORT = Number(process.env.MAIL_SINK_SMTP) || 2526
const HTTP_PORT = Number(process.env.MAIL_SINK_HTTP) || 2527
const mails = []
const pushes = []

// Undo quoted-printable (what nodemailer uses for long lines) so links read whole.
const unQp = (s) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))

function parse(raw, from, to) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/)
  const header = (name) => (head.match(new RegExp(`^${name}:\\s*(.*)$`, 'im')) || [])[1] || ''
  const body = unQp(rest.join('\n\n'))
  const subject = header('Subject').replace(/=\?utf-8\?[BQ]\?([^?]*)\?=/gi, (_, enc) => {
    try { return Buffer.from(enc, 'base64').toString('utf8') } catch { return enc }
  })
  const links = [...new Set(body.match(/https?:\/\/[^\s"'<>]+/g) || [])]
  return { from, to, subject, body, links, at: new Date().toISOString() }
}

createServer((sock) => {
  let buf = ''
  let inData = false
  let from = ''
  let to = []
  const say = (line) => sock.write(line + '\r\n')
  say('220 mail-sink ready')
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    for (;;) {
      if (inData) {
        const end = buf.indexOf('\r\n.\r\n')
        if (end < 0) return
        const raw = buf.slice(0, end).replace(/^\.\./gm, '.')
        buf = buf.slice(end + 5)
        inData = false
        mails.push(parse(raw, from, to))
        to = []
        say('250 queued')
        continue
      }
      const nl = buf.indexOf('\r\n')
      if (nl < 0) return
      const line = buf.slice(0, nl)
      buf = buf.slice(nl + 2)
      const cmd = line.slice(0, 4).toUpperCase()
      if (cmd === 'EHLO' || cmd === 'HELO') say('250 mail-sink')
      else if (cmd === 'MAIL') { from = (line.match(/<([^>]*)>/) || [])[1] || ''; say('250 ok') }
      else if (cmd === 'RCPT') { to.push((line.match(/<([^>]*)>/) || [])[1] || ''); say('250 ok') }
      else if (cmd === 'DATA') { inData = true; say('354 end with .') }
      else if (cmd === 'QUIT') { say('221 bye'); sock.end() }
      else if (cmd === 'RSET' || cmd === 'NOOP') say('250 ok')
      else say('250 ok')
    }
  })
  sock.on('error', () => {})
}).listen(SMTP_PORT, '127.0.0.1')

createHttp((req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/health') return res.end('{"ok":true}')
  if (req.url === '/mails') return res.end(JSON.stringify(mails))
  if (req.url === '/pushes') return res.end(JSON.stringify(pushes))
  if (req.url === '/push' && req.method === 'POST') {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => { try { pushes.push({ ...JSON.parse(body), at: new Date().toISOString() }) } catch { /* not JSON */ } res.end('{}') })
    return
  }
  res.statusCode = 404
  res.end('{}')
}).listen(HTTP_PORT, '127.0.0.1')

console.log(`mail-sink: SMTP 127.0.0.1:${SMTP_PORT}, HTTP 127.0.0.1:${HTTP_PORT}/mails`)
