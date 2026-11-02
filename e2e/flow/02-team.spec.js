// flow/02-team.spec.js — the team: the Owner invites one person per role (and a
// second driver) by email, each opens the link from the email, sets a password
// and lands in the staff portal with exactly their role's screens. Then: a
// resent invite ends the old link, a reset password, removing someone, and who
// may invite whom.
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, signOut, nav, navLabels, watch, toast, modal, mailTo, mailCount, linkIn, sql1, clickFor } from './lib.js'

test.describe.configure({ mode: 'serial' })

export const STAFF = {
  manager: { name: 'Drita Berisha', email: 'menaxheri@dardania.test', password: 'Menaxheri-2026', role: 'General Manager', phone: '+383 44 100 201' },
  finance: { name: 'Besnik Krasniqi', email: 'financa@dardania.test', password: 'Financa-2026!', role: 'Finance' },
  warehouse: { name: 'Luan Morina', email: 'magazina@dardania.test', password: 'Magazina-2026', role: 'Warehouse' },
  driver: { name: 'Kujtim Hoxha', email: 'shoferi1@dardania.test', password: 'Shoferi1-2026', role: 'Driver', phone: '+383 44 100 204' },
  driver2: { name: 'Valon Shala', email: 'shoferi2@dardania.test', password: 'Shoferi2-2026', role: 'Driver' },
}

// What each role's sidebar holds (employee-shell.tsx NAV, van sales on).
const NAV_OF = {
  manager: ['My tasks', 'Completed', 'Team load', 'Product catalog', 'Shop prices', 'Alerts', 'Returns', 'Vans', 'Businesses', 'Activity'],
  finance: ['My tasks', 'Completed', 'Receivables', 'Driver cash', 'Businesses', 'Activity'],
  warehouse: ['My tasks', 'Completed', 'Inventory', 'Returns', 'Vans', 'Activity'],
  driver: ['My tasks', 'Completed', "Today's route", 'My cash', 'My van', 'Activity'],
}

let ownerTok
// A retried test starts a new worker: take the ids the first test saved.
test.beforeEach(() => { const s = state().staff; if (s) for (const k of Object.keys(s)) Object.assign(STAFF[k], s[k]) })
test.beforeAll(async () => {
  const { owner } = state()
  ownerTok = (await api(null, 'POST', '/auth/login', { email: owner.email, password: owner.password, portal: 'owner' })).body.token
})

test('the Owner invites five people by email from Team', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Team')
  await expect(page.getByText('Build your team')).toBeVisible()

  for (const key of ['manager', 'finance', 'warehouse', 'driver', 'driver2']) {
    const p = STAFF[key]
    await page.getByRole('button', { name: /Invite (first )?employee|Invite another/ }).first().click()
    const m = modal(page)
    await expect(m.getByText('They get an email with a link to set their own password.')).toBeVisible()
    // Send stays off until there is a name and an email.
    await expect(m.getByRole('button', { name: 'Send invite' })).toBeDisabled()
    await m.getByLabel('Full name').fill(p.name)
    await m.getByLabel('Work email').fill(p.email)
    if (p.phone) await m.getByLabel('Phone (optional)').fill(p.phone)
    await m.locator('.role-tile', { hasText: p.role }).click()
    await expect(m.locator('.role-tile.sel')).toContainText(p.role)
    const before = await mailCount()
    const { status, body } = await clickFor(page, m.getByRole('button', { name: 'Send invite' }), 'POST', /^\/team$/)
    expect(status).toBe(200)
    // Email on: an invite link, no temporary password.
    expect(body).toMatchObject({ invited: true, emailed: true })
    expect(body.tempPassword ?? null).toBeNull()
    await toast(page, `Invite sent to ${p.email}`)
    const mail = await mailTo(p.email, { after: before })
    expect(mail.subject.length).toBeGreaterThan(3)
    expect(linkIn(mail)).toContain('localhost:5183/?link=')
    STAFF[key].memberId = body.member.id
    STAFF[key].userId = body.member.user_id ?? body.member.userId
  }
  // Five cards, each waiting for its person.
  await expect(page.locator('.emp-card:not(.emp-add)')).toHaveCount(5)
  await expect(page.locator('.emp-card', { hasText: 'Invite sent' })).toHaveCount(5)
  await expect(page.locator('.sb-item', { hasText: 'Team' }).locator('.badge')).toHaveText('5')
  // Drivers show their (empty) delivery zones.
  await expect(page.locator('.emp-card', { hasText: STAFF.driver.name })).toContainText('No zone')

  // The Team list from the API: roles and statuses.
  const rows = await list(ownerTok, '/team')
  for (const key of Object.keys(STAFF)) {
    const r = rows.find((x) => x.email === STAFF[key].email)
    expect(r, STAFF[key].email).toBeTruthy()
    expect(r.status).toBe('invited')
  }
  save({ staff: STAFF })
  w.check()
})

test('a resent invite ends the old link', async ({ page }) => {
  const p = STAFF.warehouse
  const first = linkIn(await mailTo(p.email))
  const before = await mailCount()
  const r = await api(ownerTok, 'POST', `/members/${p.memberId}/invite`)
  expect(r.status).toBe(200)
  const second = linkIn(await mailTo(p.email, { after: before }))
  expect(second).not.toBe(first)
  // The first link now opens "This link no longer works".
  await page.goto(first)
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
  const tokenOf = (l) => decodeURIComponent(new URL(l).searchParams.get('link'))
  expect((await api(null, 'GET', `/auth/link/${encodeURIComponent(tokenOf(first))}`)).body.error.code).toBe('LINK_INVALID')
  expect((await api(null, 'GET', `/auth/link/${encodeURIComponent(tokenOf(second))}`)).body).toMatchObject({ purpose: 'invite', email: p.email, workspace: state().owner.company })
})

for (const key of ['manager', 'finance', 'warehouse', 'driver', 'driver2']) {
  test(`${key}: opens the invite email, sets a password, sees only their role's screens`, async ({ page }) => {
    const w = watch(page, { allow4xx: ['/auth/link/'] }) // the used link, opened again
    const p = STAFF[key]
    const link = linkIn(await mailTo(p.email))
    await page.goto(link)
    await expect(page.getByRole('heading', { name: `Welcome, ${p.name}` })).toBeVisible()
    await expect(page.getByText(`You were added to ${state().owner.company}`)).toBeVisible()
    // Two different passwords are caught on the screen.
    await page.getByLabel('New password').fill(p.password)
    await page.getByLabel('Repeat the password').fill(p.password + 'x')
    await page.getByRole('button', { name: 'Save and sign in' }).click()
    await expect(page.getByText('The two passwords are not the same.')).toBeVisible()
    await page.getByLabel('Repeat the password').fill(p.password)
    await page.getByRole('button', { name: 'Save and sign in' }).click()

    await expect(page.locator('.port-nav-item').first()).toBeVisible({ timeout: 30_000 })
    const role = key === 'driver2' ? 'driver' : key
    expect(await navLabels(page)).toEqual(NAV_OF[role])
    await expect(page.locator('.emp-side-me')).toContainText(p.name)
    await expect(page.locator('.emp-side-me')).toContainText(p.role)
    await expect(page.locator('.port-hd h1')).toHaveText('My tasks')

    // The link was used up; the password works at the Staff door.
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible()
    await signIn(page, 'staff', p.email, p.password)
    expect(await navLabels(page)).toEqual(NAV_OF[role])
    await signOut(page)
    w.check()
  })
}

test('everyone joined: the Team screen and the activity say so', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Team')
  await expect(page.locator('.emp-card', { hasText: 'Invite sent' })).toHaveCount(0)
  await expect(page.getByText('5 team members')).toBeVisible()
  const joined = sql1("SELECT COUNT(*) n FROM activity_log WHERE workspace_id = ? AND kind = 'team.joined'", owner.workspaceId)
  expect(joined.n).toBe(5)
  // Export CSV gives a file with every member.
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()])
  const csv = await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'))
  for (const p of Object.values(STAFF)) expect(csv).toContain(p.email)
  w.check()
})

test('Reset password: a temporary password replaces the old one', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  const p = STAFF.driver2
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Team')
  const card = page.locator('.emp-card', { hasText: p.name })
  await card.getByRole('button', { name: 'Reset password' }).click()
  await expect(card.getByText(`Reset ${p.name.split(' ')[0]}’s password?`)).toBeVisible()
  const { body } = await clickFor(page, card.getByRole('button', { name: 'Reset', exact: true }), 'POST', /\/reset-password$/, { status: 200 })
  const temp = body.tempPassword
  await expect(modal(page).locator('.temp-pass')).toHaveText(temp)
  await modal(page).getByRole('button', { name: 'Done' }).click()

  expect((await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal: 'staff' })).status).toBe(401)
  const t2 = (await api(null, 'POST', '/auth/login', { email: p.email, password: temp, portal: 'staff' }))
  expect(t2.status).toBe(200)
  // Back to the chosen password (signs out the temporary session).
  const ch = await api(t2.body.token, 'POST', '/auth/password', { currentPassword: temp, newPassword: p.password })
  expect(ch.status).toBe(200)
  expect((await api(t2.body.token, 'GET', '/me')).status).toBe(401)
  w.check()
})

test('removing someone ends their access at once', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  const temp = { name: 'Genc Përkohshëm', email: 'perkohshem@dardania.test' }
  const made = await api(ownerTok, 'POST', '/team', { name: temp.name, email: temp.email, role: 'warehouse', password: 'Perkohshem-2026' })
  expect(made.status).toBe(200)
  expect(made.body.invited).toBe(false) // a typed password: no email, active straight away
  const tTok = (await api(null, 'POST', '/auth/login', { email: temp.email, password: 'Perkohshem-2026', portal: 'staff' })).body.token
  expect((await api(tTok, 'GET', '/me')).status).toBe(200)

  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Team')
  const card = page.locator('.emp-card', { hasText: temp.name })
  await card.getByRole('button', { name: `Remove ${temp.name}` }).click()
  await expect(card.getByText('Remove Genc? They lose access right away.')).toBeVisible()
  await clickFor(page, card.getByRole('button', { name: 'Remove', exact: true }), 'DELETE', /^\/team\//, { status: 200 })
  await toast(page, `${temp.name} removed`)
  await expect(page.locator('.emp-card', { hasText: temp.name })).toHaveCount(0)
  expect((await api(tTok, 'GET', '/orders')).status).toBe(401)
  expect((await api(null, 'POST', '/auth/login', { email: temp.email, password: 'Perkohshem-2026', portal: 'staff' })).status).toBe(401)
  w.check()
})

test('who may manage whom', async () => {
  const tok = async (p) => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal: 'staff' })).body.token
  const gm = await tok(STAFF.manager)
  const fin = await tok(STAFF.finance)
  const wh = await tok(STAFF.warehouse)
  const drv = await tok(STAFF.driver)

  // The General Manager may add a driver but not a Finance login, nor reset Finance's password.
  const gmFinance = await api(gm, 'POST', '/team', { name: 'X', email: 'x-fin@dardania.test', role: 'finance' })
  expect(gmFinance.status).toBe(403)
  expect((await api(gm, 'POST', `/members/${STAFF.finance.memberId}/reset-password`)).status).toBe(403)
  const gmDriver = await api(gm, 'POST', '/team', { name: 'Driver Three', email: 'shoferi3@dardania.test', role: 'driver', password: 'Shoferi3-2026' })
  expect(gmDriver.status).toBe(200)
  // Only the Owner sets delivery zones.
  expect((await api(gm, 'PATCH', `/team/${gmDriver.body.member.id}`, { zones: ['Prishtinë'] })).status).toBe(403)
  // Zones are for drivers only.
  expect((await api(ownerTok, 'PATCH', `/team/${STAFF.finance.memberId}`, { zones: ['Prishtinë'] })).status).toBe(400)
  // Finance, warehouse and drivers can't touch the team at all.
  for (const t of [fin, wh, drv]) expect((await api(t, 'POST', '/team', { name: 'Y', email: 'y@dardania.test', role: 'driver' })).status).toBe(403)
  // The same person twice is refused.
  expect((await api(ownerTok, 'POST', '/team', { name: STAFF.driver.name, email: STAFF.driver.email, role: 'driver' })).status).toBe(400)
  // Bad input.
  expect((await api(ownerTok, 'POST', '/team', { name: '', email: 'z@dardania.test', role: 'driver' })).status).toBe(400)
  expect((await api(ownerTok, 'POST', '/team', { name: 'Z', email: 'no-at-sign', role: 'driver' })).status).toBe(400)
  expect((await api(ownerTok, 'POST', '/team', { name: 'Z', email: 'z@dardania.test', role: 'owner' })).status).toBe(400)
  expect((await api(ownerTok, 'POST', '/team', { name: 'Z', email: 'z@dardania.test', role: 'driver', password: 'short' })).status).toBe(400)
  // The owner can't be reset or removed from Team.
  const ownerMember = sql1("SELECT id FROM workspace_members WHERE workspace_id = ? AND member_type = 'owner'", state().owner.workspaceId)
  expect((await api(ownerTok, 'DELETE', `/team/${ownerMember.id}`)).status).toBe(400)
  expect((await api(ownerTok, 'POST', `/members/${ownerMember.id}/reset-password`)).status).toBe(403)

  // Remove the GM's extra driver again so the team is the five people above.
  expect((await api(ownerTok, 'DELETE', `/team/${gmDriver.body.member.id}`)).status).toBe(200)
  // A joined person can't be sent an invite again.
  expect((await api(ownerTok, 'POST', `/members/${STAFF.manager.memberId}/invite`)).body.error.code).toBe('ALREADY_JOINED')
})
