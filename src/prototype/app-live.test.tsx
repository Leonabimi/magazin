// @vitest-environment jsdom
// app-live.test.tsx — the whole app against a stand-in server: the 60-second tour
// signs in to the demo account when the server has it (the sample data otherwise),
// an app brought back after more than a minute in the background pulls fresh
// data (not after a short switch away), and the Owner's step or cancel that the
// server refuses is said in words.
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
