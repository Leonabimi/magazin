// tour-screenshots.spec.js — walks every screen of the app as Owner, each
// staff role, and a Client, capturing a screenshot per screen for the
// CLAUDE.md user guide. Read-only tour: does not reset or mutate the DB.
// Run with:  KEEP_DB=1 npx playwright test tour-screenshots.spec.js
import { test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(process.cwd(), '../docs/screenshots')
mkdirSync(OUT, { recursive: true })

async function shot(page, name) {
  await page.waitForTimeout(350)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

async function login(page, portalLabel, email, password) {
  await page.goto('/')
  await page.locator('.portal-card', { hasText: portalLabel }).click()
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  const cta = { Owner: 'Continue to workspace', Staff: 'Enter your workspace', Client: 'Enter client portal' }[portalLabel]
  await page.getByRole('button', { name: cta }).click()
  await page.waitForSelector('.sb-nav, .port-nav', { timeout: 20000 })
  await page.waitForTimeout(700)
}

async function navTo(page, container, label) {
  await page.locator(container).getByText(label, { exact: true }).click()
  await page.waitForTimeout(500)
}

// ── Login screen ────────────────────────────────────────────────────────
test('login screen', async ({ page }) => {
  await page.goto('/')
  await shot(page, '00-login-owner')
  await page.locator('.portal-card', { hasText: 'Staff' }).click()
  await shot(page, '00-login-staff')
  await page.locator('.portal-card', { hasText: 'Client' }).click()
  await shot(page, '00-login-client')
})

// ── Owner ────────────────────────────────────────────────────────────────
test('owner tour', async ({ page }) => {
  await login(page, 'Owner', 'owner@northwind.test', 'NW-pass-2026')
  const screens = [
    ['Dashboard', '01-owner-dashboard'],
    ['Businesses', '02-owner-businesses'],
    ['Team', '03-owner-team'],
    ['Products', '04-owner-products'],
    ['Orders', '05-owner-orders'],
    ['Dispatch', '06-owner-dispatch'],
    ['Invoices', '07-owner-invoices'],
    ['Analytics', '08-owner-analytics'],
    ['Roles & permissions', '09-owner-permissions'],
    ['Audit log', '10-owner-audit'],
    ['Workspace settings', '11-owner-settings'],
  ]
  for (const [label, name] of screens) {
    await navTo(page, '.sb-nav', label)
    await shot(page, name)
  }
  // Order detail modal
  await navTo(page, '.sb-nav', 'Orders')
  await page.locator('.cp-order').first().click()
  await shot(page, '12-owner-order-detail')
})

// ── Staff: General Manager ─────────────────────────────────────────────
test('manager tour', async ({ page }) => {
  await login(page, 'Staff', 'marc@northwind.test', 'grove-4299')
  const screens = [
    ['My tasks', '20-manager-tasks'],
    ['Team load', '21-manager-team-load'],
    ['Product catalog', '22-manager-catalog'],
    ['Alerts', '23-manager-alerts'],
    ['Completed', '24-manager-completed'],
    ['Activity', '25-manager-activity'],
  ]
  for (const [label, name] of screens) {
    await navTo(page, '.port-nav', label)
    await shot(page, name)
  }
})

// ── Staff: Finance ───────────────────────────────────────────────────────
test('finance tour', async ({ page }) => {
  await login(page, 'Staff', 'pau@northwind.test', 'cedar-1220')
  const screens = [
    ['My tasks', '30-finance-tasks'],
    ['Receivables', '31-finance-receivables'],
    ['Completed', '32-finance-completed'],
    ['Activity', '33-finance-activity'],
  ]
  for (const [label, name] of screens) {
    await navTo(page, '.port-nav', label)
    await shot(page, name)
  }
})

// ── Staff: Warehouse ─────────────────────────────────────────────────────
test('warehouse tour', async ({ page }) => {
  await login(page, 'Staff', 'nadia@northwind.test', 'grove-6198')
  const screens = [
    ['My tasks', '40-warehouse-tasks'],
    ['Inventory', '41-warehouse-inventory'],
    ['Completed', '42-warehouse-completed'],
    ['Activity', '43-warehouse-activity'],
  ]
  for (const [label, name] of screens) {
    await navTo(page, '.port-nav', label)
    await shot(page, name)
  }
})

// ── Staff: Driver ────────────────────────────────────────────────────────
test('driver tour', async ({ page }) => {
  await login(page, 'Staff', 'ismael@northwind.test', 'amber-3830')
  const screens = [
    ['My tasks', '50-driver-tasks'],
    ["Today's route", '51-driver-route'],
    ['Completed', '52-driver-completed'],
    ['Activity', '53-driver-activity'],
  ]
  for (const [label, name] of screens) {
    await navTo(page, '.port-nav', label)
    await shot(page, name)
  }
})

// ── Client portal (shop) ─────────────────────────────────────────────────
test('client portal tour', async ({ page }) => {
  await login(page, 'Client', 'client+c-005@nw.test', 'NWclient-2026')
  const screens = [
    ['Dashboard', '60-client-dashboard'],
    ['Catalog', '61-client-catalog'],
    ['My orders', '62-client-orders'],
    ['Live tracking', '63-client-tracking'],
    ['Invoices', '64-client-invoices'],
    ['Account', '65-client-account'],
  ]
  for (const [label, name] of screens) {
    await navTo(page, '.port-nav', label)
    await shot(page, name)
  }
})
