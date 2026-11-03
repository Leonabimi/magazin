// flow/global-setup.js — before the full-flow run: the servers flow.config.js
// started answer, and the hand-over state starts empty (kept with REUSE=1).
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { API, WEB, resetState } from './lib.js'
import { COVERAGE, OUT } from './coverage.js'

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
  // Coverage is kept on disk as the run goes (the API writes its own when it stops): start from none.
  if (COVERAGE) for (const dir of ['app', 'app-raw', 'api', 'api-v8']) rmSync(resolve(OUT, dir), { recursive: true, force: true })
}
