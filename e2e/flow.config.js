// flow.config.js — the full-flow run (flow/*.spec.js): the whole app from an
// empty database, through the real UI, every role, with numbers checked.
//
//   cd e2e && npx playwright test -c flow.config.js
//
// It starts its own servers on spare ports, so a dev server on 3001/5173 is
// left alone: a mail sink (flow/mail-sink.mjs), the API on a fresh database
// (backend/data/e2e-flow.db, deleted first) and the web app (Vite).
// REUSE=1 keeps servers that are already up and the state the earlier specs
// left (report/flow/state.json), to re-run one spec while writing it.
// FLOW_BROWSER=webkit runs it in Safari's engine (npm run flow:webkit).
import { defineConfig } from '@playwright/test'
import { generateKeyPairSync } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { API_PORT, WEB_PORT, MAIL_SMTP, MAIL_HTTP } from './flow/ports.js'
import { COVERAGE, API_V8 } from './flow/coverage.js'

// Push notifications on, to throwaway keys: flow/push-sink.mjs answers Firebase
// and Apple locally and records each message (18-devices checks them).
const pem = (kind, opts) => generateKeyPairSync(kind, opts).privateKey.export({ type: 'pkcs8', format: 'pem' })
const pushEnv = {
  FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'magazin-e2e', client_email: 'push@magazin-e2e.iam.gserviceaccount.com', private_key: pem('rsa', { modulusLength: 2048 }) }),
  APNS_KEY: pem('ec', { namedCurve: 'P-256' }), APNS_KEY_ID: 'E2EKEY0001', APNS_TEAM_ID: 'E2ETEAM001', APNS_TOPIC: 'com.magazin.app', APNS_SANDBOX: '1',
  NODE_OPTIONS: `--import ${fileURLToPath(new URL('./flow/push-sink.mjs', import.meta.url))}`,
  MAIL_SINK_HTTP: String(MAIL_HTTP),
}

const reuse = process.env.REUSE === '1'
const BROWSER = process.env.FLOW_BROWSER || 'chromium'
const apiEnv = {
  PORT: String(API_PORT),
  HOST: '127.0.0.1',
  DATABASE_PATH: '../backend/data/e2e-flow.db',
  SIGNUP: 'open',
  SMTP_URL: `smtp://127.0.0.1:${MAIL_SMTP}`,
  MAIL_FROM: 'Magazin <no-reply@magazin.test>',
  PUBLIC_URL: `http://localhost:${WEB_PORT}`,
  VAN_SALES: 'on',
  OPERATOR_EMAILS: 'ops@magazin.test',
  OPERATOR_IBAN: 'XK051212012345678906',
  OPERATOR_BANK: 'Banka Ekonomike',
  JWT_SECRET: 'e2e-flow-secret-0123456789abcdefghijkl',
  LOG_LEVEL: 'warn',
}

export default defineConfig({
  testDir: './flow',
  testMatch: /\d\d-[\w-]+\.spec\.js$/,
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'report/flow-html' }],
    ['json', { outputFile: 'report/flow/results.json' }],
  ],
  globalSetup: './flow/global-setup.js',
  outputDir: 'report/flow-artifacts',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    timezoneId: 'Europe/Belgrade',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: BROWSER === 'chromium' ? { args: ['--no-sandbox'] } : {},
  },
  projects: [{ name: BROWSER, use: { browserName: BROWSER } }],
  webServer: [
    {
      command: 'node flow/mail-sink.mjs',
      url: `http://127.0.0.1:${MAIL_HTTP}/health`,
      env: { MAIL_SINK_SMTP: String(MAIL_SMTP), MAIL_SINK_HTTP: String(MAIL_HTTP) },
      reuseExistingServer: reuse,
      stdout: 'ignore',
    },
    {
      // A fresh database every run (unless REUSE=1 found the API already up).
      // exec: the stop signal reaches node, which then writes its coverage (FLOW_COVERAGE=1).
      command: 'rm -f data/e2e-flow.db data/e2e-flow.db-wal data/e2e-flow.db-shm && exec node src/server.ts',
      cwd: '../backend',
      url: `http://127.0.0.1:${API_PORT}/health`,
      env: { ...apiEnv, ...pushEnv, DATABASE_PATH: 'data/e2e-flow.db', ...(COVERAGE ? { NODE_V8_COVERAGE: API_V8 } : {}) },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 20_000 },
      reuseExistingServer: reuse,
      timeout: 60_000,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort --host 127.0.0.1`,
      cwd: '..',
      url: `http://localhost:${WEB_PORT}`,
      // Measuring: the code as written, without the React Compiler's memo checks (vite.config.js).
      env: { VITE_API_URL: `http://localhost:${API_PORT}`, ...(COVERAGE ? { MZ_NO_COMPILER: '1' } : {}) },
      reuseExistingServer: reuse,
      timeout: 120_000,
    },
  ],
})

export { apiEnv }
