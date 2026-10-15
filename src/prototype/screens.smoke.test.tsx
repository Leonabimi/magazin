// @vitest-environment jsdom
// screens.smoke.test.tsx — signs in through the real sign-in screen as the
// Owner, each staff role and a shop, with the network down (so the app runs on
// its offline demo data, data.tsx), and opens every screen in the navigation.
// A screen that throws, shows the crash card, or logs a React error fails.
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from './app.tsx'
import { ErrorBoundary } from './app-chrome.tsx'
import { SEED_EMPLOYEES } from './data.tsx'

// Maps need a real canvas and layout; the screens around them are what's under test.
vi.mock('./screens/leaflet-map.tsx', () => ({ RouteMap: () => null }))

const errors: string[] = []
beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a.map(String).join(' ').slice(0, 300)) })
  window.scrollTo = () => {}
  Element.prototype.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia ||= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never
  globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} } as never
  globalThis.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } } as never
})
afterEach(() => { cleanup(); localStorage.clear() })
afterAll(() => vi.restoreAllMocks())

async function signIn(portal: 'Owner' | 'Staff' | 'Client', email?: string) {
  render(<ErrorBoundary><App /></ErrorBoundary>)
  fireEvent.click(await screen.findByText(portal, { selector: '.portal-card *' }))
  if (email) fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: email } })
  fireEvent.submit(document.querySelector('input[type=password]')!.closest('form')!)
  await waitFor(() => expect(document.querySelector('.sb-nav, .port-nav')).toBeTruthy(), { timeout: 25_000 })
}

const navLabels = () => [...document.querySelectorAll('.sb-item, .port-nav-item')].map((e) => e.textContent!.replace(/[\d★]+$/, '').trim())

async function visitEverything() {
  const seen: string[] = []
  for (const label of navLabels()) {
    errors.length = 0
    const item = [...document.querySelectorAll<HTMLElement>('.sb-item, .port-nav-item')].find((e) => e.textContent!.startsWith(label))!
    await act(async () => { fireEvent.click(item) })
    // Screens load on first use: wait for the placeholder to go and the screen's own content to arrive.
    await waitFor(() => {
      expect(document.querySelector('.page-loading, .boot-splash')).toBeNull()
      expect(document.querySelector('.page-hd h1, .port-hd h1, .page-body, .port-main > :not(.mbar)')).toBeTruthy()
    }, { timeout: 25_000 })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) }) // effects that load data
    expect(document.body.textContent, `${label} crashed`).not.toMatch(/Something went wrong|Diçka shkoi keq/)
    expect(errors.filter((e) => !/act\(|not wrapped in act|ReactDOMTestUtils/.test(e)), `${label} logged errors`).toEqual([])
    seen.push(label)
  }
  return seen
}

/** Open the first order in the current list and step through every tab of its drawer. */
async function openOrderTabs() {
  const row = document.querySelector<HTMLElement>('.emp-row, .ocard')
  if (!row) return []
  await act(async () => { fireEvent.click(row) })
  await waitFor(() => expect(document.querySelector('.od-drawer')).toBeTruthy())
  const tabs = [...document.querySelectorAll<HTMLElement>('.od-tabs button')]
  for (const tab of tabs) {
    errors.length = 0
    await act(async () => { fireEvent.click(tab) })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(document.body.textContent, `order tab ${tab.textContent} crashed`).not.toMatch(/Something went wrong/)
    expect(errors.filter((e) => !/act\(|not wrapped in act/.test(e)), `order tab ${tab.textContent} logged errors`).toEqual([])
  }
  return tabs.map((b) => b.textContent)
}
const goTo = async (label: string) => {
  const item = [...document.querySelectorAll<HTMLElement>('.sb-item, .port-nav-item')].find((e) => e.textContent!.startsWith(label))!
  await act(async () => { fireEvent.click(item) })
  await waitFor(() => expect(document.querySelector('.page-loading')).toBeNull(), { timeout: 25_000 })
}

// Each case opens a whole portal; on a busy machine that takes more than the
// default 30 s, so these get 120 s.
// The owner sees everything: each staff sidebar item, and where the owner finds it.
// "My cash" is the driver's own hand-over, so it has no owner page.
const OWNER_HAS = {
  'My tasks': 'Orders', 'Completed': 'Orders', 'Team load': 'Team load', 'Product catalog': 'Products',
  'Shop prices': 'Shop prices', 'Alerts': 'Alerts', 'Inventory': 'Stock levels', 'Returns': 'Returns',
  'Receivables': 'Receivables', "Today's route": 'Dispatch', 'Driver cash': 'Driver cash',
  'Businesses': 'Businesses', 'Activity': 'Audit log',
}
const staffSeen = new Set<string>()
let ownerSeen: string[] = []

describe('every screen opens', { timeout: 120_000 }, () => {
  test('Owner', async () => {
    await signIn('Owner')
    const seen = await visitEverything()
    ownerSeen = seen
    expect(seen).toEqual(expect.arrayContaining(['Dashboard', 'Businesses', 'Products', 'Orders', 'Dispatch', 'Invoices', 'Analytics', 'Workspace settings',
      'Alerts', 'Team load', 'Stock levels', 'Shop prices', 'Receivables', 'Driver cash']))
    await goTo('Orders')
    expect(await openOrderTabs()).toEqual(expect.arrayContaining(['Overview', 'Lines', 'Customer', 'Timeline']))
  }, 120_000)

  test('Owner dialogs: add business, invite employee, add product, invoice + payment, add/edit flows', async () => {
    await signIn('Owner')
    /** Click the first button with this text, expect a dialog, close it. */
    const dialog = async (label: string | RegExp) => {
      errors.length = 0
      const btn = screen.getAllByRole('button', { name: label })[0]
      await act(async () => { fireEvent.click(btn) })
      await waitFor(() => expect(document.querySelector('.modal, .drawer, .od-drawer, .pf-grid')).toBeTruthy())
      expect(document.body.textContent).not.toMatch(/Something went wrong/)
      expect(errors.filter((e) => !/act\(|not wrapped in act/.test(e)), `${label} logged errors`).toEqual([])
      fireEvent.keyDown(document, { key: 'Escape' })
      await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
      const x = document.querySelector<HTMLElement>('.modal [aria-label="Close"], .modal-hd .iconbtn, .od-hd .iconbtn')
      if (x) await act(async () => { fireEvent.click(x) })
    }
    await goTo('Businesses'); await dialog(/^Add business$/)
    const card = document.querySelector<HTMLElement>('.biz-card')
    if (card) { await act(async () => { fireEvent.click(card) }); await act(async () => { await new Promise((r) => setTimeout(r, 20)) }) }
    expect(document.body.textContent).not.toMatch(/Something went wrong/)
    await goTo('Team'); await dialog(/^Invite employee$/)
    await goTo('Products'); await dialog(/^Add product$/)
    await goTo('Invoices')
    const inv = document.querySelector<HTMLElement>('.emp-row')
    if (inv) {
      await act(async () => { fireEvent.click(inv) })
      expect(document.body.textContent).not.toMatch(/Something went wrong/)
      fireEvent.keyDown(document, { key: 'Escape' })
      await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    }
    const pay = screen.queryAllByRole('button', { name: /^Record payment$/ })[0]
    if (pay) await dialog(/^Record payment$/)
  }, 120_000)

  for (const role of ['manager', 'finance', 'warehouse', 'driver']) {
    test(`Staff · ${role}`, async () => {
      const emp = SEED_EMPLOYEES.find((e) => e.role === role)!
      await signIn('Staff', emp.email)
      const seen = await visitEverything()
      seen.forEach((l) => staffSeen.add(l))
      expect(seen.length).toBeGreaterThanOrEqual(3)
      await goTo('My tasks')
      await openOrderTabs()
    }, 120_000)
  }

  test('the owner has a page for every staff sidebar item', () => {
    const missing = [...staffSeen].filter((l) => l !== 'My cash' && !ownerSeen.includes(OWNER_HAS[l as keyof typeof OWNER_HAS]))
    expect(staffSeen.size).toBeGreaterThan(5)
    expect(missing).toEqual([])
  })

  test('Client (shop)', async () => {
    await signIn('Client')
    const seen = await visitEverything()
    expect(seen).toEqual(expect.arrayContaining(['Dashboard', 'Catalog', 'My orders', 'Invoices', 'Account']))
  }, 120_000)
})
