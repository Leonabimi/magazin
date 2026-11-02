// flow/15-accounts.spec.js — looking after logins: "Forgot password?" by email
// (the link signs in and ends the other sessions; an unknown email gets the
// same answer and no email), changing a password from the menu, and deleting
// accounts: a staff login, a shop login (anonymised, its orders kept) and the
// whole second company (only after typing its name).
import { test, expect } from '@playwright/test'
import { api, list, state, signIn, nav, watch, toast, modal, mailTo, mailCount, linkIn, openLogin, sql1 } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal }))

test('Forgot password? An email link sets a new one and ends the other sessions', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  const fin = staff.finance
  const old = (await login(fin)).body.token
  await openLogin(page)
  await page.locator('.portal-card', { hasText: 'Staff' }).click()
  await page.locator('form.login-form').getByLabel('Work email').fill(fin.email)
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await expect(page.getByText("Type your email and we'll send you a link to set a new password.")).toBeVisible()
  const before = await mailCount()
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(fin.email)
  await page.getByRole('button', { name: 'Send link' }).click()
  await expect(page.getByText('Check your email')).toBeVisible()
  const link = linkIn(await mailTo(fin.email, { after: before }))

  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible()
  await expect(page.getByText(`Choose a new password for ${fin.email}`)).toBeVisible()
  const next = 'Financa-2026-new'
  await page.getByLabel('New password').fill(next)
  await page.getByLabel('Repeat the password').fill(next)
  await page.getByRole('button', { name: 'Save new password' }).click()
  await expect(page.locator('.port-nav-item').first()).toBeVisible({ timeout: 30_000 })
  // The old password and the old session are finished.
  expect((await api(old, 'GET', '/me')).status).toBe(401)
  expect((await login(fin)).status).toBe(401)
  expect((await login({ ...fin, password: next })).status).toBe(200)

  // Back to the usual one, from the menu: Change password.
  await page.getByRole('button', { name: 'Change password' }).click()
  const m = modal(page)
  await m.getByLabel('Current password').fill(next)
  await m.getByLabel('New password', { exact: true }).fill(fin.password)
  await m.getByLabel('Repeat new password').fill(fin.password + '!')
  await expect(m.getByText("The new passwords don't match.")).toBeVisible()
  await expect(m.getByRole('button', { name: 'Change password' })).toBeDisabled()
  await m.getByLabel('Repeat new password').fill(fin.password)
  await m.getByRole('button', { name: 'Change password' }).click()
  await toast(page, 'Password changed')
  expect((await login(fin)).status).toBe(200)

  // The link worked once.
  expect((await api(null, 'GET', `/auth/link/${encodeURIComponent(new URL(link).searchParams.get('link'))}`)).body.error.code).toBe('LINK_INVALID')
  // An email without a login gets the same answer, and no email is sent.
  const n = await mailCount()
  const ghost = await api(null, 'POST', '/auth/forgot', { email: 'nobody-here@dardania.test' })
  expect(ghost.status).toBe(200)
  expect(ghost.body).toEqual({ ok: true })
  await new Promise((r) => setTimeout(r, 800))
  expect(await mailCount()).toBe(n)
  w.check()
})

test('a shop login changes its password; a wrong current one is refused', async ({ page }) => {
  const w = watch(page, { allow4xx: ['/auth/password'] })
  const { shopLogins } = state()
  const me = shopLogins.fresku[0]
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Account')
  await page.locator('main').getByRole('button', { name: 'Change password' }).click()
  const m = modal(page)
  await m.getByLabel('Current password').fill('not-my-password')
  await m.getByLabel('New password', { exact: true }).fill('Fresku-2026-b')
  await m.getByLabel('Repeat new password').fill('Fresku-2026-b')
  await m.getByRole('button', { name: 'Change password' }).click()
  await expect(m.locator('.hint-box')).toBeVisible()
  await m.getByLabel('Current password').fill(me.password)
  await m.getByRole('button', { name: 'Change password' }).click()
  await toast(page, 'Password changed')
  const t = (await login({ ...me, password: 'Fresku-2026-b' }, 'client')).body.token
  expect((await api(t, 'POST', '/auth/password', { currentPassword: 'Fresku-2026-b', newPassword: me.password })).status).toBe(200)
  w.check()
})

test('a staff member deletes their own login; it is gone from the team', async ({ page }) => {
  const w = watch(page, { allow4xx: ['/auth/delete-account'] }) // the wrong password, on purpose
  const ownerTok = (await login(state().owner, 'owner')).body.token
  const p = { name: 'Arianit Tahiri', email: 'shoferi3@dardania.test', password: 'Shoferi3-2026' }
  expect((await api(ownerTok, 'POST', '/team', { ...p, role: 'driver' })).status).toBe(200)
  await signIn(page, 'staff', p.email, p.password)
  await page.getByRole('button', { name: 'Change password' }).click()
  await modal(page).getByRole('button', { name: 'Delete my account…' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('Delete my account')
  await expect(m).toContainText('Orders and invoices you handled stay with')
  await m.getByLabel('Your password').fill('wrong-password')
  await m.getByRole('button', { name: 'Delete my account' }).click()
  await expect(m.locator('.hint-box').last()).toBeVisible()
  await m.getByLabel('Your password').fill(p.password)
  await m.getByRole('button', { name: 'Delete my account' }).click()
  await expect(page.locator('.portal-card').first()).toBeVisible()
  await expect(page.getByText('Your account was deleted')).toBeVisible()
  expect((await login(p)).status).toBe(401)
  expect((await list(ownerTok, '/team')).map((x) => x.email)).not.toContain(p.email)
  w.check()
})

test('a shop login deletes itself: anonymised, and its orders stay', async ({ page }) => {
  const w = watch(page)
  const { shopLogins, orders: o } = state()
  const me = shopLogins.liria[1] // Blerina, who placed o2
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Account')
  await page.getByRole('button', { name: 'Delete account' }).click()
  const m = modal(page)
  await m.getByLabel('Your password').fill(me.password)
  await m.getByRole('button', { name: 'Delete my account' }).click()
  await expect(page.locator('.portal-card').first()).toBeVisible()
  expect((await login(me, 'client')).status).toBe(401)
  // No name or email left on the login; the order she placed is still there.
  expect(sql1('SELECT COUNT(*) n FROM users WHERE email = ?', me.email).n).toBe(0)
  const ownerTok = (await login(state().owner, 'owner')).body.token
  expect((await list(ownerTok, '/orders')).find((x) => x.id === o.o2.id).stage).toBe('delivered')
  // The other Kafe Liria login still works.
  expect((await login(shopLogins.liria[0], 'client')).status).toBe(200)
  w.check()
})

test('the second company deletes everything, only after typing its name', async ({ page }) => {
  const w = watch(page)
  const { other, owner } = state()
  await signIn(page, 'owner', other.email, other.password)
  await page.getByRole('button', { name: 'Change password' }).first().click()
  await modal(page).getByRole('button', { name: 'Delete my account…' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('Delete workspace and account')
  await m.getByLabel('Your password').fill(other.password)
  await expect(m.getByRole('button', { name: 'Delete everything' })).toBeDisabled()
  await m.getByLabel(`Type “${other.company}” to confirm`).fill('Ilirida')
  await expect(m.getByRole('button', { name: 'Delete everything' })).toBeDisabled()
  await m.getByLabel(`Type “${other.company}” to confirm`).fill(other.company.toLowerCase())
  await m.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page.locator('.portal-card').first()).toBeVisible()
  await expect(page.getByText(`${other.company} was deleted`)).toBeVisible()
  expect((await login(other, 'owner')).status).toBe(401)
  expect(sql1('SELECT COUNT(*) n FROM workspaces WHERE name = ?', other.company).n).toBe(0)
  expect(sql1("SELECT COUNT(*) n FROM businesses WHERE name = 'Bar Ilirida'").n).toBe(0)
  // Dardania is untouched.
  expect((await login(owner, 'owner')).status).toBe(200)
  w.check()
})
