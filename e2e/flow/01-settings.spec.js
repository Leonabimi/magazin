// flow/01-settings.spec.js — Workspace settings: the company details every
// invoice prints (NUI, VAT number, address, IBAN with its checksum), the
// delivery schedule (days, cut-off, minimum order → the next delivery dates),
// test fiscal receipts, the fiscal register, and the getting-started list.
import { test, expect } from '@playwright/test'
import { api, get, save, state, signIn, nav, watch, toast, day } from './lib.js'

const workspace = async (tok) => (await get(tok, '/workspace')).workspace

test.describe.configure({ mode: 'serial' })

export const COMPANY = {
  nui: '811234567',
  vatNumber: '330123456',
  address: 'Rr. Nëna Terezë 12, 10000 Prishtinë',
  phone: '+383 38 123 456',
  email: 'fatura@dardania.test',
  iban: 'XK05 1212 0123 4567 8906',
  footer: 'Nr. biznesi 70123456 · Pagesa brenda 30 ditëve',
  exempt: 'Lines at 0% VAT are exempt under Law No. 05/L-037 on Value Added Tax.',
  // Mon, Wed, Thu, Fri, Sat: no deliveries on Tuesday or Sunday.
  days: [1, 3, 4, 5, 6],
  cutoff: '23:30',
  minOrder: 30,
}

/** The next delivery dates as delivery.ts works them out, for checking the server. */
export function expectedDates(days, cutoff, n = 4) {
  const tz = 'Europe/Belgrade'
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
  let plus = hm < cutoff ? 1 : 2
  const out = []
  while (out.length < n && plus < 30) {
    const d = day(plus)
    const iso = ((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
    if (days.includes(iso)) out.push(d)
    plus++
  }
  return out
}

let tok
test.beforeAll(async () => {
  const { owner } = state()
  const r = await api(null, 'POST', '/auth/login', { email: owner.email, password: owner.password, portal: 'owner' })
  tok = r.body.token
})

test('company details: the missing-details hint, a bad IBAN, then saved and on the preview', async ({ page }) => {
  const w = watch(page, { allow4xx: ['/workspace'] })
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Workspace settings')
  await expect(page.getByRole('heading', { name: 'Company' })).toBeVisible()

  // A new workspace has no tax ID or address: invoices would be missing them.
  await expect(page.locator('.hint-box').first()).toContainText('Add your tax ID and address')
  await expect(page.getByLabel('Legal name')).toHaveValue(owner.company)
  await expect(page.getByLabel('Country')).toHaveValue('XK')
  // Nothing changed yet → Save is off.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()

  await page.getByLabel('Tax ID (NUI)').fill(COMPANY.nui)
  await page.getByLabel('VAT number (Nr. TVSH), if VAT-registered').fill(COMPANY.vatNumber)
  await page.getByLabel('Address').fill(COMPANY.address)
  await page.getByLabel('Phone').fill(COMPANY.phone)
  await page.getByLabel('Billing email').fill(COMPANY.email)
  await page.getByLabel('Note on invoices with 0% VAT lines (legal basis of the exemption)').fill(COMPANY.exempt)
  await page.getByLabel('Invoice footer (registry details, payment terms…)').fill(COMPANY.footer)
  await expect(page.locator('.hint-box', { hasText: 'Add your' })).toHaveCount(0)

  // One wrong digit in the IBAN: the server refuses it and nothing is saved.
  await page.getByLabel('IBAN for bank transfers').fill('XK05 1212 0123 4567 8907')
  const [bad] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/workspace') && r.request().method() === 'PATCH'),
    page.getByRole('button', { name: 'Save', exact: true }).click(),
  ])
  expect(bad.status()).toBe(400)
  await expect(page.locator('.hint-box').filter({ hasText: 'IBAN' })).toBeVisible()
  expect((await workspace(tok)).vat_id).toBeNull()

  await page.getByLabel('IBAN for bank transfers').fill(COMPANY.iban)
  const [ok] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/workspace') && r.request().method() === 'PATCH'),
    page.getByRole('button', { name: 'Save', exact: true }).click(),
  ])
  expect(ok.status()).toBe(200)
  await toast(page, 'Settings saved')

  // The invoice preview shows what will be printed.
  const preview = page.locator('.settings-inv')
  await expect(preview).toContainText(owner.company)
  await expect(preview).toContainText(`NUI ${COMPANY.nui}`)
  await expect(preview).toContainText(`VAT no. ${COMPANY.vatNumber}`)
  await expect(preview).toContainText('Prishtinë')
  await expect(preview).toContainText('IBAN XK05 1212 0123 4567 8906')
  await expect(preview).toContainText(COMPANY.footer)

  const ws = await workspace(tok)
  expect(ws).toMatchObject({ vat_id: COMPANY.nui, vat_number: COMPANY.vatNumber, address: COMPANY.address, phone: COMPANY.phone, email: COMPANY.email, iban: 'XK051212012345678906', invoice_note: COMPANY.footer })
  w.check()
})

test('the server checks each field', async () => {
  const bad = [
    [{ iban: 'XK00 0000 0000 0000 0000' }, 'IBAN'],
    [{ vatId: 'NUI/1234#' }, 'tax id'],
    [{ vatNumber: 'VAT?99' }, 'VAT number'],
    [{ email: 'not-an-email' }, 'email'],
    [{ name: '   ' }, 'company name'],
    [{ country: 'FR' }, 'country'],
    [{ deliveryDays: [] }, 'delivery day'],
    [{ deliveryDays: [0, 8] }, 'delivery day'],
    [{ orderCutoff: '25:00' }, 'cut-off'],
    [{ minOrder: -5 }, 'minimum'],
    [{ fiscalMode: 'live' }, 'fiscalMode'],
  ]
  for (const [body, word] of bad) {
    const r = await api(tok, 'PATCH', '/workspace', body)
    expect(r.status, JSON.stringify(body)).toBe(400)
    expect(r.body.error.message.toLowerCase()).toContain(word.toLowerCase())
  }
  // Spaces and dots in a tax id are dropped, letters made capitals.
  const norm = await api(tok, 'PATCH', '/workspace', { vatId: ' 811 234.567 ' })
  expect(norm.status).toBe(200)
  expect((await workspace(tok)).vat_id).toBe(COMPANY.nui)
  // ATK mode needs certified software: refused with its own code.
  const atk = await api(tok, 'PATCH', '/workspace', { fiscalMode: 'atk' })
  expect(atk.status).toBe(422)
  expect(atk.body.error.code).toBe('FISCAL_NOT_CERTIFIED')
})

test('country switch warns and Undo changes puts everything back', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Workspace settings')
  await page.getByLabel('Country').selectOption('ES')
  await expect(page.getByText("New products will use Spain's VAT rates")).toBeVisible()
  await expect(page.getByLabel('Tax ID (NIF)')).toBeVisible()
  await page.getByRole('button', { name: 'Undo changes' }).click()
  await expect(page.getByLabel('Country')).toHaveValue('XK')
  await expect(page.getByLabel('Tax ID (NUI)')).toHaveValue(COMPANY.nui)
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  w.check()
})

test('deliveries: days, cut-off and a minimum order give the next delivery dates', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Workspace settings')
  const daysGroup = page.getByRole('group', { name: 'Days you deliver' })
  // Each weekday is a button named after its day (the group's label doesn't swallow Monday's name).
  const dayBtn = (d) => daysGroup.getByRole('button', { name: d, exact: true })
  // Default: Monday to Saturday.
  for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) await expect(dayBtn(d)).toHaveAttribute('aria-pressed', 'true')
  await expect(dayBtn('Sun')).toHaveAttribute('aria-pressed', 'false')

  // No Tuesday deliveries.
  await dayBtn('Tue').click()
  await expect(dayBtn('Tue')).toHaveAttribute('aria-pressed', 'false')
  await page.getByLabel('Order cut-off').fill(COMPANY.cutoff)
  await page.getByLabel('Minimum order (€, 0 = none)').fill('30')
  await expect(page.getByText("Shops can't send orders under €30.00; your team still can.")).toBeVisible()
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/workspace') && r.request().method() === 'PATCH'),
    page.getByRole('button', { name: 'Save', exact: true }).click(),
  ])
  expect(resp.status()).toBe(200)
  await toast(page, 'Settings saved')
  await expect(page.getByText('A shop ordering now can pick:')).toBeVisible()

  const ws = await workspace(tok)
  expect(ws.deliveryDays).toEqual(COMPANY.days)
  expect(ws.orderCutoff).toBe(COMPANY.cutoff)
  expect(ws.minOrder).toBe(COMPANY.minOrder)
  // The dates match the rule: tomorrow before the cut-off, never a Tuesday or Sunday.
  const want = expectedDates(COMPANY.days, COMPANY.cutoff, 4)
  expect(ws.deliveryDates.slice(0, 4)).toEqual(want)
  for (const d of ws.deliveryDates) expect([2, 0]).not.toContain(new Date(d + 'T12:00:00Z').getUTCDay())
  save({ company: COMPANY, deliveryDates: ws.deliveryDates })

  // Saving all days off is impossible from the screen: the last pressed day stays on.
  w.check()
})

test('consumer receipts in Test mode, and the fiscal register is intact', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Workspace settings')
  const fiscal = page.locator('section', { hasText: 'Receipts for individual customers' })
  // ATK mode can't be picked until the software is certified.
  await expect(fiscal.locator('option[value=atk]')).toHaveAttribute('disabled', '')
  await fiscal.getByLabel('Fiscal receipts').selectOption('test')
  await expect(fiscal.getByText('Test receipts are for trying the flow.')).toBeVisible()
  await fiscal.getByLabel('Unit number (ATK)').fill('01')
  await fiscal.getByLabel('POS number (ATK)').fill('02')
  await fiscal.getByRole('button', { name: 'Save receipt settings' }).click()
  await toast(page, 'Settings saved')
  const ws = await workspace(tok)
  expect(ws).toMatchObject({ fiscal_mode: 'test', fiscal_unit: '01', fiscal_pos: '02' })

  // No documents yet: the register is intact and empty.
  const reg = page.locator('section', { hasText: 'Fiscal register' })
  await reg.getByRole('button', { name: 'Check the register' }).click()
  await expect(reg.getByRole('status')).toContainText('Intact: 0 documents')

  // The subscription panel is there for the Owner.
  await expect(page.getByRole('heading', { name: 'Magazin subscription' })).toBeVisible()

  // The dashboard's getting-started list ticks "company details".
  await nav(page, 'Dashboard')
  await expect(page.getByText('33%')).toBeVisible()
  w.check()
})
