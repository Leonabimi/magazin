// global-setup.js — checks both servers are up and empties the database so the
// Playwright run starts from a blank slate.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const API = process.env.API_URL || 'http://localhost:3001'
const WEB = process.env.WEB_URL || 'http://localhost:5173'

export default async function globalSetup() {
  for (const [label, url] of [['API', API + '/health'], ['web', WEB]]) {
    try {
      const r = await fetch(url)
      if (!r.ok) throw new Error(String(r.status))
    } catch (cause) {
      throw new Error(
        `${label} not reachable at ${url}. Start it first:\n` +
        `  API:  cd backend && npm run dev\n` +
        `  web:  npm run dev   (repo root)\n`,
        { cause },
      )
    }
  }

  if (process.env.KEEP_DB !== '1') {
    const seed = resolve(process.cwd(), '../backend/src/seed.ts')
    execFileSync('node', [seed, '--reset'], { stdio: 'inherit' })
    console.log('database reset to empty — the run will create everything through the UI.\n')
  }
}
