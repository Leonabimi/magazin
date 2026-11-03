// @vitest-environment jsdom
// app-live.test.tsx — the whole app against a stand-in server: the 60-second tour
// signs in to the demo account when the server has it (the sample data otherwise),
// an app brought back after more than a minute in the background pulls fresh
// data (not after a short switch away), and the Owner's step or cancel that the
// server refuses is said in words. Opening the app with a saved session: the
// server confirms it, or says it ended (back to sign-in), or can't be reached
// (the saved session stays); a session ended while open says why. The Owner's
// Orders: one shop only, every open order selected and moved on together.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from './app.tsx'
import { ErrorBoundary } from './app-chrome.tsx'
import { registerToast } from './runtime.ts'

vi.mock('./screens/leaflet-map.tsx', () => ({ RouteMap: () => null }))
beforeAll(() => {
  window.scrollTo = () => {}
  Element.prototype.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia ||= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never
  globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} } as never
})
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete (document as { hidden?: boolean }).hidden })

/** Answers like a Magazin server whose workspace has the demo Owner; records each path asked for. */
function server(orders: unknown[] = [], refuse = '') {
  const asked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const path = new URL(url, 'http://x').pathname.replace(/^\/api/, '')
    asked.push(`${init?.method || 'GET'} ${path}`)
    if (refuse && init?.method === 'POST' && /^\/orders\/[^/]+\/(approve|cancel)$/.test(path)) {
      return { ok: false, status: 422, text: async () => JSON.stringify({ error: { code: 'WRONG_STAGE', message: refuse } }) }
    }
    const body: Record<string, unknown> =
      path === '/orders' ? { orders, cursor: '1' }
      : path === '/auth/login' ? { token: 'tok', user: { email: JSON.parse(init!.body!).email } }
      : path === '/me' ? { user: { name: 'Pronari', email: 'pronari@dardania-demo.com' }, workspace: { name: 'Dardania Pije (server)', country: 'XK' }, memberType: 'owner', role: 'owner', permissions: [] }
      : path === '/auth/signup-open' ? { open: false }
      : { orders: [], products: [], businesses: [], members: [], invoices: [], promotions: [], shopPrices: [], balances: [], activity: [] }
    return { ok: true, status: 200, text: async () => JSON.stringify(body) }
  }))
  return asked
}

describe('the live app', () => {
  test('the tour signs in to the demo account when the server has it', async () => {
    const asked = server()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /tour|demo/i }))
    await waitFor(() => expect(asked).toContain('POST /auth/login'))
    expect(await screen.findAllByText('Dardania Pije (server)', {}, { timeout: 10_000 })).not.toHaveLength(0)
  })

  test('back from the background after more than a minute it reloads; after a few seconds it does not', async () => {
    const asked = server()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /tour|demo/i }))
    await screen.findAllByText('Dardania Pije (server)', {}, { timeout: 10_000 })
    await waitFor(() => expect(asked.filter((a) => a.startsWith('GET /products')).length).toBeGreaterThan(0))
    const loads = () => asked.filter((a) => a.startsWith('GET /products')).length
    const away = (ms: number) => {
      const now = Date.now()
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      vi.spyOn(Date, 'now').mockReturnValue(now + ms)
      Object.defineProperty(document, 'hidden', { value: false, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      vi.mocked(Date.now).mockRestore()
    }
    const before = loads()
    away(5_000)
    await new Promise((r) => setTimeout(r, 50))
    expect(loads()).toBe(before)
    away(61_000)
    await waitFor(() => expect(loads()).toBe(before + 1))
  })
})

describe("the Owner's orders against the server", () => {
  test('a step and a cancel the server refuses are said in words', async () => {
    const order = { id: 'o1', code: 'ORD-30157', business_id: 'b1', business_name: 'Market Liria', city: 'Prishtinë', total: 20, stage: 'pending', placed_at: new Date().toISOString(), lines: [{ sku: 'A', name: 'Birra Peja', qty: 2, price: 10, vat_rate: 18 }] }
    const asked = server([order], 'Someone else already approved ORD-30157')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })   // the toast host lives outside <App> (main.tsx)
    render(<ErrorBoundary><App /></ErrorBoundary>)
    fireEvent.click(await screen.findByText('Owner', { selector: '.portal-card *' }))
    fireEvent.submit(document.querySelector('input[type=password]')!.closest('form')!)
    await waitFor(() => expect(document.querySelector('.sb-nav')).toBeTruthy(), { timeout: 10_000 })
    fireEvent.click([...document.querySelectorAll<HTMLElement>('.sb-item')].find((e) => e.textContent!.startsWith('Orders'))!)
    const row = await waitFor(() => { const r = [...document.querySelectorAll<HTMLElement>('tr')].find((tr) => tr.textContent!.includes('ORD-30157')); expect(r).toBeTruthy(); return r! })
    fireEvent.click([...row.querySelectorAll('button')].find((b) => /Approve/.test(b.textContent!))!)
    await waitFor(() => expect(said).toEqual(['Someone else already approved ORD-30157']))
    expect(asked).toContain('POST /orders/o1/approve')
    expect(asked).toContain('POST /orders/o1/approve')
    fireEvent.click(row)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }))
    await waitFor(() => expect(said).toHaveLength(2))
    expect(asked).toContain('POST /orders/o1/cancel')
    off()
  })
})

describe('opening the app with a saved session', () => {
  const saved = { type: 'owner', live: true, email: 'pronari@dardania-demo.com', name: 'Pronari', company: 'Dardania Pije (saved)', role: 'owner', permissions: [] }
  const withSaved = () => { localStorage.setItem('mz_token', 'tok-saved'); localStorage.setItem('mz_user', JSON.stringify(saved)) }
  afterEach(() => { localStorage.clear() })

  test('the server confirms it: straight in', async () => {
    withSaved()
    server()
    render(<App />)
    await waitFor(() => expect(document.querySelector('.sb-nav')).toBeTruthy())
    expect((await screen.findAllByText('Dardania Pije (server)', {}, { timeout: 10_000 })).length).toBeGreaterThan(0)
  })

  test('the server says it ended: back to the sign-in screen', async () => {
    withSaved()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'password changed' } }) })))
    render(<App />)
    expect(await screen.findByText('Owner', { selector: '.portal-card *' }, { timeout: 10_000 })).toBeTruthy()
    expect(localStorage.getItem('mz_user')).toBeNull()
  })

  test('no network: the saved session stays, on the cached data', async () => {
    withSaved()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    render(<App />)
    await waitFor(() => expect(document.querySelector('.sb-nav')).toBeTruthy())
    await new Promise((r) => setTimeout(r, 50))
    expect(document.querySelector('.sb-nav')).toBeTruthy()
    expect(localStorage.getItem('mz_user')).not.toBeNull()
  })

  test('a session the server ends while the app is open: signed out, and told why', async () => {
    withSaved()
    server()
    const said: [string, string | undefined][] = []
    const off = registerToast((m: string, o?: { kind?: string }) => { said.push([m, o?.kind]); return 1 })
    render(<App />)
    await waitFor(() => expect(document.querySelector('.sb-nav')).toBeTruthy())
    window.dispatchEvent(new CustomEvent('mz:session-ended', { detail: { message: 'Your account was deleted', kind: 'ok' } }))
    expect(await screen.findByText('Owner', { selector: '.portal-card *' })).toBeTruthy()
    expect(said).toEqual([['Your account was deleted', 'ok']])
    off()
  })
})

describe("the Owner's Orders screen", () => {
  const o = (code: string, shop: string, stage: string) => ({ id: `id-${code}`, code, business_id: shop, business_name: shop === 'b1' ? 'Market Liria' : 'Kafe Diamond', city: 'Prishtinë', total: 20, stage, placed_at: new Date().toISOString(), lines: [{ sku: 'A', name: 'Birra Peja', qty: 2, price: 10, vat_rate: 18 }] })
  const signIn = async () => {
    render(<ErrorBoundary><App /></ErrorBoundary>)
    fireEvent.click(await screen.findByText('Owner', { selector: '.portal-card *' }))
    fireEvent.submit(document.querySelector('input[type=password]')!.closest('form')!)
    await waitFor(() => expect(document.querySelector('.sb-nav')).toBeTruthy(), { timeout: 10_000 })
    fireEvent.click([...document.querySelectorAll<HTMLElement>('.sb-item')].find((e) => e.textContent!.startsWith('Orders'))!)
    await waitFor(() => expect(document.querySelectorAll('table.ord-table tbody tr').length).toBeGreaterThan(0))
  }
  const codes = () => [...document.querySelectorAll('table.ord-table tbody tr b.mono')].map((b) => b.textContent)

  test('one shop only; every open order selected and moved on together; selection cleared', async () => {
    const asked = server([o('ORD-1', 'b1', 'pending'), o('ORD-2', 'b2', 'delivered'), o('ORD-3', 'b2', 'pending'), o('ORD-4', 'b2', 'approved')])
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await signIn()
    fireEvent.change(screen.getByRole('combobox', { name: /Business/ }), { target: { value: 'Kafe Diamond' } })
    expect(codes()).toEqual(['ORD-4', 'ORD-3', 'ORD-2'])
    const all = screen.getByRole('checkbox', { name: 'Select all open orders' })
    fireEvent.click(all)
    expect((screen.getByRole('checkbox', { name: 'Select ORD-3' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('checkbox', { name: 'Select ORD-2' })).toBeNull()      // delivered: nothing to select
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ORD-4' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select ORD-4' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move to next step' }))
    await waitFor(() => expect(said[0]).toBe('2 orders moved on'))
    await waitFor(() => expect(asked).toEqual(expect.arrayContaining(['POST /orders/id-ORD-3/approve', 'POST /orders/id-ORD-4/invoice'])))
    fireEvent.click(all)
    fireEvent.click(all)
    expect((screen.getByRole('checkbox', { name: 'Select ORD-3' }) as HTMLInputElement).checked).toBe(false)
    off()
  })
})
