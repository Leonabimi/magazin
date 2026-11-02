// flow/00-signup.spec.js — from nothing to a workspace: the sign-in screen's
// three doors and language switch, sign-up checks, the new Owner's dashboard,
// signing out and in again, wrong passwords and the sign-in lockout.
import { test, expect } from '@playwright/test'
import { API, api, get, save, signIn, signOut, openLogin, watch, sql1, navLabels, list } from './lib.js'

test.describe.configure({ mode: 'serial' })

export const OWNER = { name: 'Arben Gashi', email: 'owner@dardania.test', password: 'Owner-pass-2026', company: 'Dardania Test SH.P.K.' }

test('the sign-in screen: three doors, Albanian and English', async ({ page }) => {
  const w = watch(page)
  await openLogin(page)
  for (const door of ['Owner', 'Staff', 'Client']) await expect(page.locator('.portal-card', { hasText: door })).toBeVisible()

  // Each door changes the form: the Owner has Sign in + Create workspace, the others one tab.
  await page.locator('.portal-card', { hasText: 'Staff' }).click()
  await expect(page.locator('.login-title')).toHaveText('Sign in as staff')
  await expect(page.locator('.login-tabs button')).toHaveCount(1)
  await page.locator('.portal-card', { hasText: 'Client' }).click()
  await expect(page.locator('.login-title')).toHaveText('Sign in to order')
  await expect(page.locator('form.login-form').getByLabel('Contact email')).toBeVisible()
  await page.locator('.portal-card', { hasText: 'Owner' }).click()
  await expect(page.locator('.login-tabs button')).toHaveText(['Sign in', 'Create workspace'])

  // Shqip translates the screen; English brings it back. The choice is remembered.
  await page.getByRole('button', { name: 'Shqip' }).first().click()
  await expect(page.locator('.login-title')).not.toHaveText('Sign in as Owner')
  const sq = await page.locator('.login-title').innerText()
  expect(sq).toMatch(/Hyr|Pronar/i)
  await page.reload()
  await expect(page.locator('.login-title')).toHaveText(sq)
  await page.getByRole('button', { name: 'English' }).first().click()
  await expect(page.locator('.login-title')).toHaveText('Sign in as Owner')

  // The legal pages the footer links to are served by the API.
  for (const path of ['/privacy', '/terms']) {
    const r = await fetch(API + path)
    expect(r.status, path).toBe(200)
    expect(await r.text()).toContain('Magazin')
  }
  w.check()
})

test('sign-up refuses what it must', async ({ page }) => {
  // Through the API: short password, missing fields.
  expect((await api(null, 'POST', '/auth/signup', { email: 'x@dardania.test', password: 'short', name: 'X', company: 'X' })).status).toBe(400)
  expect((await api(null, 'POST', '/auth/signup', { email: '', password: 'long-enough-1' })).status).toBe(400)
  // The operator's own email can't sign up (OPERATOR_EMAILS).
  const op = await api(null, 'POST', '/auth/signup', { email: 'ops@magazin.test', password: 'long-enough-1', name: 'Ops', company: 'Ops' })
  expect(op.status).toBeGreaterThanOrEqual(400)

  // Through the form: the browser stops a short password and an unticked box before any request.
  await openLogin(page)
  await page.locator('.login-tabs button', { hasText: 'Create workspace' }).click()
  const f = page.locator('form.login-form')
  await f.getByLabel('Full name').fill(OWNER.name)
  await f.getByLabel('Company / workspace').fill(OWNER.company)
  await f.getByLabel('Work email').fill(OWNER.email)
  await f.getByLabel('Password').fill('short')
  let sent = false
  page.on('request', (r) => { if (r.url().endsWith('/auth/signup')) sent = true })
  await f.locator('button[type=submit]').click()
  await f.getByLabel('Password').fill(OWNER.password)
  await f.locator('button[type=submit]').click() // terms not ticked yet
  await page.waitForTimeout(500)
  expect(sent, 'the form must not send without 8+ characters and the terms box').toBe(false)
  await expect(f.getByLabel('Password')).toHaveAttribute('minlength', '8')
})

test('the Owner creates the workspace and lands on an empty dashboard', async ({ page }) => {
  const w = watch(page)
  await openLogin(page)
  await page.locator('.login-tabs button', { hasText: 'Create workspace' }).click()
  await expect(page.locator('.login-title')).toHaveText('Create your workspace')
  const f = page.locator('form.login-form')
  await f.getByLabel('Full name').fill(OWNER.name)
  await f.getByLabel('Company / workspace').fill(OWNER.company)
  await f.getByLabel('Work email').fill(OWNER.email)
  await f.getByLabel('Password').fill(OWNER.password)
  await f.locator('.terms-check input').check()
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/auth/signup')),
    f.locator('button[type=submit]').click(),
  ])
  expect(resp.status()).toBe(200)
  const body = await resp.json()
  expect(body.workspace.name).toBe(OWNER.company)
  expect(body.terms?.accepted).toBe(true)

  // Ticking the box at sign-up means no terms gate on the dashboard.
  await expect(page.locator('.sb-item').first()).toBeVisible()
  await expect(page.locator('#terms-title')).toHaveCount(0)
  await expect(page.getByText('Good ', { exact: false }).first()).toContainText('Arben')
  await expect(page.getByText(OWNER.company).first()).toBeVisible()

  // Every Owner screen is in the sidebar, including the admin ones.
  const labels = await navLabels(page)
  for (const l of ['Dashboard', 'Businesses', 'Team', 'Products', 'Orders', 'Promotions', 'Dispatch', 'Returns', 'Vans', 'Invoices', 'Analytics', 'Roles & permissions', 'Audit log', 'Workspace settings']) {
    expect(labels, `sidebar has ${l}`).toContain(l)
  }
  expect(labels).not.toContain('Platform') // only the operator

  // A new workspace: nothing in it, the getting-started list at step 1 of 6.
  await expect(page.getByText('Set up your workspace')).toBeVisible()
  await expect(page.getByText('17%')).toBeVisible()
  for (const k of ['Awaiting approval', 'Receivables']) await expect(page.locator('.kpi', { hasText: k })).toBeVisible()
  await expect(page.locator('.kpi', { hasText: 'Receivables' })).toContainText('€0')

  // The server agrees: Owner, Kosovo, the workspace's time zone, an empty workspace.
  const tok = await page.evaluate(() => localStorage.getItem('mz_token'))
  const me = await get(tok, '/me')
  expect(me.role ?? me.membership?.role_key).toBe('owner')
  expect(me.workspace.country).toBe('XK')
  expect(me.workspace.timeZone).toBe('Europe/Belgrade')
  expect(me.permissions.length).toBe(25)
  for (const path of ['/products', '/businesses', '/orders', '/invoices']) {
    expect(await list(tok, path), path).toHaveLength(0)
  }
  const ws = sql1('SELECT id, terms_version FROM workspaces WHERE name = ?', OWNER.company)
  expect(ws?.id).toBeTruthy()
  expect(ws.terms_version).toBeTruthy()
  save({ owner: { ...OWNER, workspaceId: ws.id } })

  // The same email can't make a second workspace.
  const dup = await api(null, 'POST', '/auth/signup', { email: OWNER.email, password: 'another-pass-1', name: 'Y', company: 'Y' })
  expect(dup.status).toBe(400)
  w.check()
})

test('signing out, a wrong password, then signing in again', async ({ page }) => {
  const w = watch(page)
  await signIn(page, 'owner', OWNER.email, OWNER.password)
  await signOut(page)
  // Signed out: the token is gone and a reload stays on the sign-in screen.
  expect(await page.evaluate(() => localStorage.getItem('mz_token'))).toBeNull()
  await page.reload()
  await expect(page.locator('.portal-card').first()).toBeVisible()

  const bad = await signIn(page, 'owner', OWNER.email, 'not-the-password', { expectOk: false })
  expect(bad.status()).toBe(401)
  await expect(page.locator('.login-form .hint-box')).toContainText('Invalid email or password.')

  // An unknown email gets the very same answer.
  const unknown = await api(null, 'POST', '/auth/login', { email: 'nobody@dardania.test', password: 'whatever-123', portal: 'owner' })
  expect(unknown.status).toBe(401)
  expect(unknown.body.error.code).toBe('UNAUTHORIZED')

  await signIn(page, 'owner', OWNER.email, OWNER.password)
  // Reloading keeps the session (saved per device).
  await page.reload()
  await expect(page.locator('.sb-item').first()).toBeVisible()
  w.check()
})

test('eight wrong passwords lock that email for a while', async () => {
  const email = 'lockout@dardania.test'
  let last
  for (let i = 0; i < 8; i++) last = await api(null, 'POST', '/auth/login', { email, password: 'wrong-' + i, portal: 'owner' })
  expect(last.status).toBe(401)
  const locked = await api(null, 'POST', '/auth/login', { email, password: 'wrong-9', portal: 'owner' })
  expect(locked.status).toBe(429)
  expect(locked.body.error.code).toBe('TOO_MANY_ATTEMPTS')
  // Another email from the same place is not locked.
  const other = await api(null, 'POST', '/auth/login', { email: OWNER.email, password: OWNER.password, portal: 'owner' })
  expect(other.status).toBe(200)
})
