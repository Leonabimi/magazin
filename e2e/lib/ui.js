// lib/ui.js — page-object helpers that drive the real Magazin UI.
import { expect } from '@playwright/test'

const API = process.env.API_URL || 'http://localhost:3001'

// Set a React-controlled <input>/<select>/<textarea> value the way a user would,
// bypassing Playwright's fill() for range inputs.
export async function setControlled(locator, value) {
  await locator.evaluate((el, value) => {
    const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype
      : el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(value))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, value)
}

// Raw API call from inside the page (same origin rules as the app). `token`
// optional (e.g. for /auth/login).
export function apiCall(page, token, method, path, body) {
  return page.evaluate(async ({ API, token, method, path, body }) => {
    const res = await fetch(API + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    let json = {}
    try { json = await res.json() } catch { /* empty */ }
    return { status: res.status, body: json }
  }, { API, token, method, path, body })
}

// ── Login / signup ────────────────────────────────────────────────────
export async function signUpOwner(page, { name, email, company, password }) {
  await page.goto('/')
  await page.locator('.portal-card', { hasText: 'Owner' }).click()
  await page.getByRole('button', { name: 'Create workspace' }).click()
  const form = page.locator('form.login-form')
  await form.getByLabel('Full name').fill(name)
  await form.getByLabel('Company / workspace').fill(company)
  await form.getByLabel('Work email').fill(email)
  await form.getByLabel('Password').fill(password)
  await form.getByRole('checkbox', { name: /I accept the Terms of service/ }).check()
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/auth/signup') && r.status() === 200),
    form.locator('button[type="submit"]').click(),
  ])
  // Landed in the owner workspace.
  await expect(page.locator('.sb-org b')).toHaveText(company, { timeout: 20_000 })
  return page.evaluate(() => localStorage.getItem('mz_token'))
}

export async function signInPortal(page, portal, email, password) {
  await page.goto('/')
  const label = { owner: 'Owner', staff: 'Staff', client: 'Client' }[portal]
  await page.locator('.portal-card', { hasText: label }).click()
  const form = page.locator('form.login-form')
  await form.getByLabel(portal === 'client' ? 'Contact email' : 'Work email').fill(email)
  await form.getByLabel('Password').fill(password)
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/auth/login')),
    form.locator('button[type="submit"]').click(),
  ])
}

// ── Owner workspace navigation ────────────────────────────────────────
export async function gotoSection(page, label) {
  await page.locator('.sb-item', { hasText: label }).first().click()
  await expect(page.locator('.topbar .crumb b')).toHaveText(label, { timeout: 10_000 })
}

// ── Team ──────────────────────────────────────────────────────────────
// Returns the temp password shown in the invite toast.
export async function inviteEmployee(page, { name, email, role, phone }) {
  await page.getByRole('button', { name: /Invite (first )?employee/ }).first().click()
  const modal = page.locator('.modal-bg .modal')
  await modal.getByLabel('Full name').fill(name)
  await modal.getByLabel('Work email').fill(email)
  if (phone) await modal.getByLabel('Phone').fill(phone)
  await modal.locator('.role-tile', { hasText: role }).click()
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/team') && r.request().method() === 'POST'),
    modal.getByRole('button', { name: 'Send invite' }).click(),
  ])
  const body = await resp.json()
  // Without email the temporary password is shown once in its own dialog: close it.
  if (body?.tempPassword) await page.locator('.modal').getByRole('button', { name: 'Done' }).click()
  await expect(modal).toBeHidden({ timeout: 10_000 })
  return body?.tempPassword || null
}

// ── Businesses ────────────────────────────────────────────────────────
export async function addBusiness(page, b) {
  await page.getByRole('button', { name: /Add (first )?business/ }).first().click()
  const modal = page.locator('.modal-bg .modal')
  await modal.getByLabel('Business name').fill(b.name)
  await modal.getByLabel('City').fill(b.city)
  if (b.contact) await modal.getByLabel('Contact person').fill(b.contact)
  if (b.email) await modal.getByLabel('Contact email').fill(b.email)
  await modal.locator('.seg button', { hasText: b.tier }).click()
  await setControlled(modal.locator('input[type="range"]'), b.limit)
  await modal.getByLabel('Payment terms').selectOption(String(b.terms))
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/businesses') && r.request().method() === 'POST' && r.status() === 200),
    modal.getByRole('button', { name: 'Add business' }).click(),
  ])
  await expect(modal).toBeHidden({ timeout: 10_000 })
}

// ── Products ──────────────────────────────────────────────────────────
export async function addProduct(page, p) {
  await page.getByRole('button', { name: /Add (first )?product/ }).first().click()
  const modal = page.locator('.modal-bg .modal')
  await modal.getByLabel('Product name').fill(p.name)
  await modal.getByLabel('Category').selectOption({ label: p.cat })
  if (p.sku) await modal.getByLabel('SKU').fill(p.sku)
  if (p.volume) await modal.getByLabel('Volume / size').fill(p.volume)
  if (p.unitsPerCase) await modal.getByLabel('Units per case').fill(String(p.unitsPerCase))
  if (p.cost) await modal.getByLabel('Cost price').fill(String(p.cost))
  await modal.getByLabel('Sale price').fill(String(p.price))
  await modal.getByLabel('VAT rate').selectOption(String(p.vat))
  await modal.getByLabel('Stock on hand').fill(String(p.stock))
  await modal.getByLabel('Par (low-stock alert)').fill(String(p.par))
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/products') && r.request().method() === 'POST' && r.status() === 200),
    modal.getByRole('button', { name: 'Save product' }).click(),
  ])
  await expect(modal).toBeHidden({ timeout: 10_000 })
}

export { API }
