// flow/global-setup.js — before the full-flow run: the servers flow.config.js
// started answer, and the hand-over state starts empty (kept with REUSE=1).
import { API, WEB, resetState } from './lib.js'

export default async function globalSetup() {
  for (const url of [API + '/health', WEB]) {
    const r = await fetch(url).catch((e) => ({ ok: false, status: e.message }))
    if (!r.ok) throw new Error(`${url} is not answering (${r.status})`)
  }
  const health = await (await fetch(API + '/health')).json()
  if (!health.signup || !health.mail || !health.features?.vanSales) {
    throw new Error('the API must run with sign-up open, email on and van sales on: ' + JSON.stringify(health))
  }
  if (process.env.REUSE !== '1') resetState()
}
