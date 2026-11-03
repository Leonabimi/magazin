// flow/push-sink.mjs — loaded into the full-flow API (node --import): Firebase
// (Android) and Apple (iPhone) push services are answered here instead of on the
// internet, and every notification the server sends is recorded in the mail
// sink (GET /pushes), so the specs can check who was told what, in which
// language. The server's own push code (backend/src/push.ts) runs unchanged,
// down to signing its tokens. A device token that starts with "gone-" is one the
// service no longer knows (the app was removed): 404 / 410, as the real ones say.
import http2 from 'node:http2'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'

const SINK = `http://127.0.0.1:${process.env.MAIL_SINK_HTTP || 2527}/push`
const realFetch = globalThis.fetch
const record = (entry) => realFetch(SINK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry) }).catch(() => {})

// Android: Firebase sign-in, then one HTTP request per message.
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  if (u === 'https://oauth2.googleapis.com/token') {
    const assertion = new URLSearchParams(String(init.body)).get('assertion') || ''
    return Response.json(assertion.split('.').length === 3 ? { access_token: 'e2e-fcm-access', expires_in: 3600 } : { error: 'invalid_grant' }, { status: assertion ? 200 : 400 })
  }
  if (u.startsWith('https://fcm.googleapis.com/v1/projects/')) {
    const { message } = JSON.parse(String(init.body))
    if (String(message.token).startsWith('gone-')) return new Response('{"error":{"status":"NOT_FOUND","message":"UNREGISTERED"}}', { status: 404 })
    await record({ platform: 'android', token: message.token, title: message.notification.title, body: message.notification.body, data: message.data, channel: message.android?.notification?.channel_id, authorized: init.headers?.authorization === 'Bearer e2e-fcm-access' })
    return Response.json({ name: 'projects/magazin-e2e/messages/1' })
  }
  return realFetch(url, init)
}

// iPhone: APNs over HTTP/2, one session per message.
http2.connect = (host) => {
  const session = new EventEmitter()
  session.close = () => {}
  session.request = (headers) => {
    const req = new EventEmitter()
    req.setTimeout = () => req
    req.close = () => {}
    req.end = (payload) => {
      const token = String(headers[':path']).split('/').pop()
      const gone = token.startsWith('gone-')
      setImmediate(async () => {
        if (!gone) {
          const { aps, ...data } = JSON.parse(String(payload))
          await record({ platform: 'ios', token, title: aps.alert.title, body: aps.alert.body, data, host, topic: headers['apns-topic'], authorized: String(headers.authorization).startsWith('bearer ') })
        }
        req.emit('response', { ':status': gone ? 410 : 200 })
        if (gone) req.emit('data', '{"reason":"Unregistered"}')
        req.emit('end')
      })
    }
    return req
  }
  return session
}
syncBuiltinESMExports()

// Measuring coverage (NODE_V8_COVERAGE): leave through exit so Node writes it.
if (process.env.NODE_V8_COVERAGE) for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0))
