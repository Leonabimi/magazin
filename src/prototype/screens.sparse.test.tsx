// @vitest-environment jsdom
// screens.sparse.test.tsx — the smoke test again (every screen of every role, the
// network down so the offline sample is used), but with the sample's optional
// details taken away: shops with no contact, phone, email, address, limit or
// colour; orders with no notes, driver, delivery day or step times; products
// with no cost, par level, brand or barcode; staff with no phone. A screen that
// assumed one of them is there would crash or log an error here.
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('./screens/leaflet-map.tsx', () => ({ RouteMap: () => null }))
vi.mock('./data.tsx', async (orig) => {
  const m = await orig<typeof import('./data.tsx')>()
  const drop = (o: Record<string, unknown>, keys: string[]) => { for (const k of keys) delete o[k] }
  for (const c of m.SEED_CLIENTS as Record<string, unknown>[]) drop(c, ['contact', 'phone', 'email', 'address', 'limit', 'color', 'vatId', 'vatNumber', 'notes', 'terms'])
  for (const p of m.SEED_PRODUCTS as Record<string, unknown>[]) drop(p, ['cost', 'par', 'brand', 'volume', 'barcode', 'unitsPerCase', 'reorderQty'])
  for (const e of m.SEED_EMPLOYEES as Record<string, unknown>[]) drop(e, ['phone', 'joined', 'color'])
  for (const o of m.SEED_ORDERS as Record<string, unknown>[]) {
    drop(o, ['notes', 'deliveryDate', 'priority'])
    if (o.stage !== 'delivery') drop(o, ['driver'])
    for (const k of ['approvedAt', 'invoicedAt', 'pickedAt']) if (o.stage === 'delivered') o[k] = null
  }
  return m
})
const { App } = await import('./app.tsx')
const { ErrorBoundary } = await import('./app-chrome.tsx')
const { SEED_EMPLOYEES } = await import('./data.tsx')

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
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const ok = (what: string) => {
  expect(document.body.textContent, `${what} crashed`).not.toMatch(/Something went wrong/)
  expect(errors.filter((e) => !/act\(|not wrapped in act/.test(e)), `${what} logged errors`).toEqual([])
}

/** Every screen in the navigation, and the first order or card on each, with every tab of its drawer. */
async function visitEverything() {
  for (const label of navLabels()) {
    errors.length = 0
    const item = [...document.querySelectorAll<HTMLElement>('.sb-item, .port-nav-item')].find((e) => e.textContent!.startsWith(label))!
    await act(async () => { fireEvent.click(item) })
    await waitFor(() => expect(document.querySelector('.page-loading, .boot-splash')).toBeNull(), { timeout: 25_000 })
    await settle()
    ok(label)
    const row = document.querySelector<HTMLElement>('main .emp-row, main .ocard, main .biz-card, main .prod-tile')
    if (row) {
      await act(async () => { fireEvent.click(row) })
      await settle()
      for (const tab of [...document.querySelectorAll<HTMLElement>('.od-tabs button')]) { await act(async () => { fireEvent.click(tab) }); await settle() }
      ok(`${label} → first item`)
      fireEvent.keyDown(document, { key: 'Escape' })
      const close = document.querySelector<HTMLElement>('.od-hd .iconbtn, .modal-hd .iconbtn, .drw-hd .iconbtn')
      if (close) await act(async () => { fireEvent.click(close) })
      await settle()
    }
  }
}

describe('every screen with sparse data', { timeout: 180_000 }, () => {
  test('Owner', async () => { await signIn('Owner'); await visitEverything() }, 180_000)
  for (const role of ['manager', 'finance', 'warehouse', 'driver']) {
    test(`Staff · ${role}`, async () => {
      await signIn('Staff', SEED_EMPLOYEES.find((e) => e.role === role)!.email)
      await visitEverything()
    }, 180_000)
  }
  test('Client (shop)', async () => { await signIn('Client'); await visitEverything() }, 180_000)
})
