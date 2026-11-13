// flow/lib.js — helpers shared by the full-flow specs: the API from Node, the
// state one spec hands the next, signing in through the real doors, the
// sidebars, the mail sink, and a watch on every page for errors.
import { test as base, expect } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { API_PORT, WEB_PORT, MAIL_HTTP } from './ports.js'
import { COVERAGE, API_V8, addBrowserCoverage } from './coverage.js'

/** Playwright's test, whose `page` also records code coverage under FLOW_COVERAGE=1 (coverage.js). */
export const test = base.extend({
  page: async ({ page, browserName }, use) => {
    const on = COVERAGE && browserName === 'chromium'
    if (on) await coverPage(page)
    await use(page)
    if (on) await uncoverPage(page)
  },
  // Pages a test opens itself (browser.newContext → newPage) are recorded too, until their context closes.
  browser: [async ({ browser, browserName }, use) => {
    if (!(COVERAGE && browserName === 'chromium')) return use(browser)
    const newContext = browser.newContext.bind(browser)
    browser.newContext = async (...args) => {
      const ctx = await newContext(...args)
      const pages = []
      const newPage = ctx.newPage.bind(ctx)
      ctx.newPage = async () => { const p = await newPage(); await coverPage(p); pages.push(p); return p }
      const close = ctx.close.bind(ctx)
      ctx.close = async (...a) => { for (const p of pages) await uncoverPage(p); return close(...a) }
      return ctx
    }
    await use(browser)
  }, { scope: 'worker' }],
})
/** Starts recording a Chromium page's coverage (once). */
export async function coverPage(page) {
  if (page.__covered) return
  page.__covered = true
  await page.coverage.startJSCoverage({ resetOnNavigation: false })
  // A new document (sign-in, reload, an emailed link) drops what the old one ran,
  // so it is kept first. (Not from a route: coverage can't be read mid-navigation.)
  for (const name of ['goto', 'reload']) {
    const go = page[name].bind(page)
    page[name] = async (...args) => {
      if (page.__covered) {
        await addBrowserCoverage(await page.coverage.stopJSCoverage()).catch(() => {})
        await page.coverage.startJSCoverage({ resetOnNavigation: false })
      }
      return go(...args)
    }
  }
}
/** Stops recording and keeps what the page ran. */
export async function uncoverPage(page) {
  if (!page.__covered || page.isClosed()) return
  page.__covered = false
  await addBrowserCoverage(await page.coverage.stopJSCoverage()).catch(() => {})
}
export { expect }

export const API = `http://localhost:${API_PORT}`
export const WEB = `http://localhost:${WEB_PORT}`
const MAIL = `http://127.0.0.1:${MAIL_HTTP}`
const REPORT = resolve(import.meta.dirname, '../report/flow')
const STATE = resolve(REPORT, 'state.json')
export const BACKEND = resolve(import.meta.dirname, '../../backend')
export const DB_FILE = resolve(BACKEND, 'data/e2e-flow.db')
mkdirSync(REPORT, { recursive: true })

// ── State: what earlier specs made (ids, logins, order codes) ─────────
export function state() {
  return existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {}
}
export function save(patch) {
  const next = { ...state(), ...patch }
  writeFileSync(STATE, JSON.stringify(next, null, 2))
  return next
}
export function resetState() { writeFileSync(STATE, '{}') }

// ── The API, straight from Node ────────────────────────────────────────
export async function api(token, method, path, body, headers = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json
  try { json = text ? JSON.parse(text) : null } catch { json = text }
  return { status: res.status, body: json }
}

/** Signs in through the API and returns the token (for checks, not for the flow). */
export async function token(email, password, portal) {
  const r = await api(null, 'POST', '/auth/login', { email, password, portal })
  if (r.status !== 200) throw new Error(`login ${email} (${portal}) → ${r.status} ${JSON.stringify(r.body)}`)
  return r.body.token
}

/** GET that must succeed; returns the body. */
export async function get(tok, path) {
  const r = await api(tok, 'GET', path)
  if (r.status !== 200) throw new Error(`GET ${path} → ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}

/** GET a list endpoint and unwrap it ({ products: [...] } → [...]). */
export async function list(tok, path) {
  const body = await get(tok, path)
  if (Array.isArray(body)) return body
  const arr = Object.values(body).find(Array.isArray)
  if (!arr) throw new Error(`GET ${path}: no list in ${JSON.stringify(body).slice(0, 200)}`)
  return arr
}

/** Rows of a read-only SQL query on the test database (better-sqlite3 from backend/). */
let ro = null
export function sql(query, ...params) {
  if (!ro) {
    const Database = createRequire(resolve(BACKEND, 'package.json'))('better-sqlite3')
    ro = new Database(DB_FILE, { readonly: true, fileMustExist: true })
  }
  return ro.prepare(query).all(...params)
}
export const sql1 = (query, ...params) => sql(query, ...params)[0]

/** The backend's integrity check (stock, orders, invoices, balances, register). */
export function dbCheck() {
  try {
    const out = execFileSync('node', ['src/db-check.ts'], {
      cwd: BACKEND, env: { ...process.env, DATABASE_PATH: DB_FILE }, encoding: 'utf8',
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: String(e.stdout || '') + String(e.stderr || '') }
  }
}

/** Runs one of the backend's hand-run scripts against the test database. */
export function backendScript(file, args = [], env = {}) {
  return execFileSync('node', [file, ...args], {
    cwd: BACKEND, encoding: 'utf8',
    env: { ...process.env, DATABASE_PATH: DB_FILE, JWT_SECRET: 'e2e-flow-secret-0123456789abcdefghijkl', LOG_LEVEL: 'silent', ...(COVERAGE ? { NODE_V8_COVERAGE: API_V8 } : {}), ...env },
  })
}

// ── Mail sink ──────────────────────────────────────────────────────────
export async function mails() {
  const r = await fetch(MAIL + '/mails')
  return r.json()
}
/** Waits for the newest email to `to` received after `since` (ms count of mails). */
export async function mailTo(to, { after = 0, timeout = 15_000 } = {}) {
  const end = Date.now() + timeout
  for (;;) {
    const all = await mails()
    const m = all.slice(after).filter((x) => x.to.map((s) => s.toLowerCase()).includes(to.toLowerCase())).pop()
    if (m) return m
    if (Date.now() > end) throw new Error(`no email to ${to} (have ${all.length})`)
    await new Promise((r) => setTimeout(r, 300))
  }
}
export async function mailCount() { return (await mails()).length }
/** Push notifications the API sent (flow/push-sink.mjs records them in the mail sink). */
export async function pushes() {
  const r = await fetch(MAIL + '/pushes')
  return r.json()
}
/** Waits until a push to `token` with a title containing `title` arrives (after the first `after` pushes). */
export async function pushTo(token, title, { after = 0, timeout = 15_000 } = {}) {
  const end = Date.now() + timeout
  for (;;) {
    const p = (await pushes()).slice(after).find((x) => x.token === token && (!title || x.title.includes(title)))
    if (p) return p
    if (Date.now() > end) throw new Error(`no push "${title}" to ${token}: ${JSON.stringify((await pushes()).slice(after))}`)
    await new Promise((r) => setTimeout(r, 250))
  }
}
/** The app link (`?link=…`) in an email. */
export function linkIn(mail) {
  const l = mail.links.find((x) => x.includes('link='))
  if (!l) throw new Error('no link in ' + mail.subject)
  return l
}

// ── A watch on the page: JavaScript errors and failed API calls ───────
/**
 * Collects page errors, console errors and API answers ≥ 500 (and ≥ 400
 * unless `allow4xx` matches the path). `check()` fails the test with the list.
 */
export function watch(page, { allow4xx = [] } = {}) {
  const problems = []
  void recordToasts(page)
  page.on('pageerror', (e) => problems.push('page error: ' + e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text()
    // The browser logs every non-2xx fetch as a console error; those are judged below.
    if (/Failed to load resource/.test(text)) return
    problems.push('console error: ' + text)
  })
  page.on('response', (r) => {
    const url = r.url()
    if (!url.startsWith(API)) return
    const path = url.slice(API.length)
    const s = r.status()
    if (s >= 500) problems.push(`${s} ${r.request().method()} ${path}`)
    else if (s >= 400 && s !== 401 && !allow4xx.some((p) => (p instanceof RegExp ? p.test(path) : path.startsWith(p)))) {
      problems.push(`${s} ${r.request().method()} ${path}`)
    }
  })
  return {
    problems,
    allow: (p) => allow4xx.push(p),
    check: () => expect(problems, 'errors on the page').toEqual([]),
  }
}

// ── Signing in through the doors ───────────────────────────────────────
const DOOR = { owner: 'Owner', staff: 'Staff', client: 'Client' }

/** Opens the sign-in screen with English chosen. */
export async function openLogin(page) {
  await page.goto('/')
  // Whoever was signed in on this page is signed out (the saved session and caches go).
  const signedIn = await page.evaluate(() => {
    const had = !!localStorage.getItem('mz_token')
    for (const k of Object.keys(localStorage)) if (k === 'mz_token' || k === 'mz_user' || k.startsWith('mz_cache:')) localStorage.removeItem(k)
    localStorage.setItem('mz_lang', 'en')
    return had
  })
  if (signedIn) await page.reload()
  await page.locator('.portal-card').first().waitFor()
}

export async function signIn(page, door, email, password, { expectOk = true } = {}) {
  await recordToasts(page)
  await openLogin(page)
  await page.locator('.portal-card', { hasText: DOOR[door] }).click()
  if (door === 'owner') await page.locator('.login-tabs button', { hasText: 'Sign in' }).click()
  const form = page.locator('form.login-form')
  await form.getByLabel(door === 'client' ? 'Contact email' : 'Work email').fill(email)
  await form.getByLabel('Password').fill(password)
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/auth/login') && r.request().method() === 'POST'),
    form.locator('button[type="submit"]').click(),
  ])
  if (expectOk) {
    expect(resp.status(), `sign-in ${email}`).toBe(200)
    await shellReady(page, door)
  }
  return resp
}

/** Waits for the signed-in shell of a door. */
export async function shellReady(page, door) {
  if (door === 'owner') await expect(page.locator('.sb-item').first()).toBeVisible({ timeout: 30_000 })
  else await expect(page.locator('.port-nav-item').first()).toBeVisible({ timeout: 30_000 })
}

export async function signOut(page) {
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await expect(page.locator('.portal-card').first()).toBeVisible()
}

/** Owner sidebar (`.sb-item`) or staff / shop sidebar (`.port-nav-item`). */
export async function nav(page, label) {
  const exact = new RegExp(`^\\s*${esc(label)}\\s*$`)
  const owner = page.locator('.sb-item').filter({ has: page.locator('.lbl', { hasText: exact }) })
  const item = (await owner.count())
    ? owner.first()
    : page.locator('.port-nav-item').filter({ has: page.locator('span:not(.port-badge)', { hasText: exact }) }).first()
  await item.click()
  await expect(item).toHaveAttribute('aria-current', 'page')
  await page.waitForTimeout(250)
}

/** The labels in the sidebar of whoever is signed in. */
export async function navLabels(page) {
  const owner = await page.locator('.sb-item .lbl').allInnerTexts()
  if (owner.length) return owner.map((s) => s.trim())
  return (await page.locator('.port-nav-item > span:not(.port-badge)').allInnerTexts()).map((s) => s.trim())
}

export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The open modal (topmost). */
export const modal = (page) => page.locator('.modal-bg .modal').last()

/** Records every toast the app shows (they last a few seconds), from before the app starts. */
export async function recordToasts(page) {
  if (page.__mzToasts) return
  page.__mzToasts = true
  const install = () => {
    window.__mzToasts = window.__mzToasts || []
    const rec = () => {
      for (const el of document.querySelectorAll('.toast-msg, .cp-toast')) {
        const text = el.innerText
        if (text && !window.__mzToasts.includes(text)) window.__mzToasts.push(text)
      }
    }
    new MutationObserver(rec).observe(document, { childList: true, subtree: true, characterData: true })
  }
  await page.addInitScript(install)
  await page.evaluate(install).catch(() => {})
}

/** Waits for a toast with this text: on screen now, or shown since the page loaded. */
export async function toast(page, text) {
  await page.waitForFunction((want) => (window.__mzToasts || []).some((x) => x.includes(want))
    || [...document.querySelectorAll('.toast, .cp-toast, [role=status]')].some((el) => el.innerText.includes(want)), text, { timeout: 15_000 })
}
/** The text of the toast that contains `part` (recorded, so it may have gone already). */
export const toastText = (page, part) => page.evaluate((p) => (window.__mzToasts || []).find((x) => x.includes(p)) || '', part)

/** Clicks and waits for one API answer; returns { status, body }. */
export async function clickFor(page, locator, method, pathRe, { status } = {}) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().startsWith(API) && r.request().method() === method && pathRe.test(r.url().slice(API.length))),
    locator.click(),
  ])
  let body = null
  try { body = await resp.json() } catch { /* empty */ }
  if (status !== undefined) expect(resp.status(), `${method} ${resp.url()} ${JSON.stringify(body)}`).toBe(status)
  return { status: resp.status(), body }
}

/** € amount as the app prints it in English: €1,234.50 */
export const eur = (n) => '€' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Rounds to cents like the server's money(). */
export const money = (n) => Math.round((n + Number.EPSILON) * 100) / 100

/** A YYYY-MM-DD day in Europe/Belgrade, `plus` days from today. */
export function day(plus = 0) {
  const d = new Date(Date.now() + plus * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}
export const month = () => day(0).slice(0, 7)

/** The control of a FormField whose label is exactly `label` (getByLabel also reads a select's value). */
export function field(scope, label) {
  const page = scope.page ? scope.page() : scope
  const lbl = page.locator('.form-lbl').filter({ hasText: new RegExp(`^\\s*${esc(label)}\\s*$`) })
  return scope.locator('label.form-field').filter({ has: lbl }).locator('input, select, textarea').first()
}
