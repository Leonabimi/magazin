// @vitest-environment jsdom
// app-chrome.test.tsx — the offline banner (no signal; a delivery the server
// refused turns it into a button that lists what each one held, until the
// driver marks it done), the install button, the crash screen, pull to refresh,
// and the Magazin subscription banners. Also: the list closes after the last
// one is done (the next refusal shows the button), names found elsewhere, a
// thrown non-Error, and a scrolled list that does not pull.
import type * as React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '../api.ts'
import { ErrorBoundary, InstallButton, OfflineBanner, PullToRefresh, SubscriptionBanner } from './app-chrome.tsx'
import { clearOutbox, keepUnsent, unsent } from './outbox.ts'
import * as runtime from './runtime.ts'
import { mzApp } from './runtime.ts'
import { registerPWA } from '../pwa.ts'

const reportError = vi.hoisted(() => vi.fn())
vi.mock('./error-report.ts', () => ({ reportError }))

afterEach(() => { cleanup(); clearOutbox(); localStorage.clear(); vi.restoreAllMocks(); mzApp.current = null })

describe('deliveries that could not be sent', () => {
  test('the banner opens their list: order, shop, reason, cash, returns, empties; Done clears each', () => {
    keepUnsent({
      apiId: 'a1', code: 'ORD-30157', shop: 'Market Liria', at: '2026-10-12T08:30:00.000Z', cash: 20,
      names: { 'BIR-001': 'Birra Peja', crate: 'Arkë Peja' },
      returns: { 'BIR-001': { qty: '2', reason: 'damaged' } }, empties: { crate: '3' },
    }, new ApiError(422, 'WRONG_STAGE', 'x', { stage: 'delivered' }))
    render(<OfflineBanner />)
    fireEvent.click(screen.getByRole('button', { name: "1 delivery couldn't be sent" }))
    const dialog = document.querySelector('.modal')!
    expect(dialog.textContent).toContain('ORD-30157 · Market Liria')
    expect(dialog.textContent).toContain('ORD-30157 was already delivered by someone else.')
    expect(dialog.textContent).toContain('€20.00')
    expect(dialog.textContent).toContain('2 × Birra Peja (Damaged)')
    expect(dialog.textContent).toContain('3 × Arkë Peja')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(unsent()).toEqual([])
    expect(document.querySelector('.modal, .offline-banner')).toBeNull()
  })
  test('a new refusal shows up without a reload', () => {
    render(<OfflineBanner />)
    expect(document.querySelector('.offline-banner')).toBeNull()
    act(() => { keepUnsent({ apiId: 'a2', code: 'ORD-2', at: '2026-10-12T09:00:00.000Z' }, new ApiError(404, 'NOT_FOUND', 'order not found')) })
    expect(screen.getByRole('button', { name: "1 delivery couldn't be sent" })).toBeTruthy()
  })
})

describe('no signal', () => {
  test('the banner says the data shown is the last synced; it goes when the signal is back', () => {
    render(<OfflineBanner />)
    expect(document.querySelector('.offline-banner')).toBeNull()
    act(() => { window.dispatchEvent(new Event('offline')) })
    expect(screen.getByRole('status').textContent).toBe('Offline — showing the last synced data')
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('Install the app', () => {
  test('nothing until the browser offers it; then its own prompt', async () => {
    registerPWA()
    render(<InstallButton />)
    expect(screen.queryByText('Install the app')).toBeNull()
    const prompt = vi.fn().mockResolvedValue(undefined)
    act(() => { window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })) })
    expect(screen.getByText('works offline · opens full-screen')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Install the app/ })) })
    expect(prompt).toHaveBeenCalled()
    expect(screen.queryByText('Install the app')).toBeNull()      // used up
  })

  test('on iPhone Safari it shows how to add it to the Home Screen', () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', configurable: true })
    try {
      render(<InstallButton compact />)
      const btn = screen.getByRole('button', { name: /Install the app/ })
      expect(screen.queryByText('works offline · opens full-screen')).toBeNull()
      fireEvent.click(btn)
      expect(document.querySelector('.install-ios')!.textContent).toContain('Add to Home Screen')
      fireEvent.click(btn)
      expect(document.querySelector('.install-ios')).toBeNull()
    } finally { delete (navigator as unknown as Record<string, unknown>).userAgent }
  })
})

describe('the crash screen', () => {
  test('a screen that throws shows it instead of a blank app, reports it, and can try again or reload', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = true
    function Screen() { if (broken) throw new Error('cannot read stock of undefined'); return <p>Orders</p> }
    render(<ErrorBoundary><Screen /></ErrorBoundary>)
    expect(screen.getByText('Something went wrong')).toBeTruthy()
    expect(screen.getByText('cannot read stock of undefined')).toBeTruthy()
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'cannot read stock of undefined', stack: expect.stringContaining('Components:') }))
    const reload = vi.fn()
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: 'Reload app' }))
    expect(reload).toHaveBeenCalled()
    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('Orders')).toBeTruthy()
  })
})

describe('pull to refresh', () => {
  const touch = (type: string, y?: number, target: Element = document.body) => {
    const e = new Event(type, { bubbles: true })
    Object.defineProperty(e, 'touches', { value: y == null ? [] : [{ clientY: y }] })
    act(() => { target.dispatchEvent(e) })
  }
  test('pulled far enough at the top it reloads the live data; a short pull or an open dialog does nothing', async () => {
    let done = () => {}
    const reload = vi.fn(() => new Promise<void>((r) => { done = r }))
    mzApp.current = { live: true, reload, user: null }
    render(<PullToRefresh />)
    touch('touchstart', 100); touch('touchmove', 150); touch('touchend')
    expect(reload).not.toHaveBeenCalled()                       // 50 px is not enough
    touch('touchstart', 100); touch('touchmove', 90)
    expect(document.querySelector('.ptr')).toBeNull()           // upwards: nothing
    touch('touchmove', 300)
    expect(screen.getByText('Release to refresh')).toBeTruthy()
    touch('touchend')
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('Refreshing…')
    await act(async () => { done() })
    expect(document.querySelector('.ptr')).toBeNull()

    // A dialog open, a text box, or the offline demo: no pull.
    const dialog = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'modal-bg' }))
    touch('touchstart', 100); touch('touchmove', 400); touch('touchend')
    dialog.remove()
    const input = document.body.appendChild(document.createElement('input'))
    touch('touchstart', 100, input); touch('touchmove', 400, input); touch('touchend', undefined, input)
    input.remove()
    mzApp.current = { live: false, reload, user: null }
    touch('touchstart', 100); touch('touchmove', 400); touch('touchend')
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('the Magazin subscription', () => {
  const invoice = { number: 'MZ-2026-0042', amount: 99, dueOn: '2026-11-10' }
  test('due soon and overdue: the Owner only, with View', () => {
    const onOpen = vi.fn()
    const { rerender, container } = render(<SubscriptionBanner owner onOpen={onOpen} billing={{ state: 'due_soon', dueOn: '2026-11-10', lockOn: '2026-11-24', invoice }} />)
    expect(container.textContent).toContain('Your Magazin invoice MZ-2026-0042 (€99.00) is due on 10 Nov 2026.')
    fireEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(onOpen).toHaveBeenCalled()
    rerender(<SubscriptionBanner owner billing={{ state: 'overdue', dueOn: '2026-11-10', lockOn: '2026-11-24', invoice }} />)
    expect(container.textContent).toContain('Unpaid on 24 Nov 2026, the workspace becomes read-only.')
    expect(container.querySelector('.sub-banner.warn')).toBeTruthy()
    rerender(<SubscriptionBanner owner={false} billing={{ state: 'overdue', dueOn: '2026-11-10', lockOn: '2026-11-24', invoice }} />)
    expect(container.textContent).toBe('')
    rerender(<SubscriptionBanner owner billing={{ state: 'ok', dueOn: null, lockOn: null }} />)
    expect(container.textContent).toBe('')
    rerender(<SubscriptionBanner owner billing={null} />)
    expect(container.textContent).toBe('')
  })
  test('read-only: everyone is told, the Owner how to pay', () => {
    const onOpen = vi.fn()
    const { rerender } = render(<SubscriptionBanner owner onOpen={onOpen} billing={{ state: 'locked', dueOn: null, lockOn: null, invoice }} />)
    expect(screen.getByRole('alert').textContent).toContain('the Magazin invoice MZ-2026-0042 is unpaid')
    fireEvent.click(screen.getByRole('button', { name: 'How to pay' }))
    expect(onOpen).toHaveBeenCalled()
    rerender(<SubscriptionBanner owner={false} billing={{ state: 'locked', dueOn: null, lockOn: null }} />)
    expect(screen.getByRole('alert').textContent).toContain('Ask the owner.')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('refused deliveries: the rest of their states', () => {
  const refuse = (u: Record<string, unknown>) => keepUnsent({ at: '2026-10-12T08:30:00.000Z', ...u } as never, new ApiError(404, 'NOT_FOUND', 'order not found'))

  test('once the last is done the list closes: the next refusal shows the button, not the list', () => {
    refuse({ apiId: 'a1', code: 'ORD-1' })
    render(<OfflineBanner />)
    fireEvent.click(screen.getByRole('button', { name: "1 delivery couldn't be sent" }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    act(() => { refuse({ apiId: 'a2', code: 'ORD-2' }) })
    expect(document.querySelector('.modal')).toBeNull()
    expect(screen.getByRole('button', { name: "1 delivery couldn't be sent" })).toBeTruthy()
  })

  test('refused while offline: both said on the button', () => {
    refuse({ apiId: 'a1', code: 'ORD-1' })
    render(<OfflineBanner />)
    act(() => { window.dispatchEvent(new Event('offline')) })
    expect(screen.getByRole('button').textContent).toBe("1 delivery couldn't be sent · Offline — showing the last synced data")
    act(() => { window.dispatchEvent(new Event('online')) })
  })

  test('names from the order and the catalog when not kept; unknown ones by code; empty amounts left out; no shop name', () => {
    const { current } = runtime
    const saved = { ORDERS: current.ORDERS, PRODUCTS: current.PRODUCTS }
    current.ORDERS = [{ apiId: 'a1', client: { name: 'Kafe Diamond' }, lines: [{ sku: 'BIR-001', name: 'Birra Peja' }] }] as never
    current.PRODUCTS = [{ id: 'p-crate', name: 'Arkë Peja' }] as never
    refuse({ apiId: 'a1', code: 'ORD-1', returns: { 'BIR-001': { qty: 2, reason: 'damaged' }, 'XYZ-9': { qty: 1, reason: 'expired' }, 'NIL-1': null, 'ZERO-1': { qty: 'abc' } }, empties: { 'p-crate': 3, 'p-gone': 4, 'p-none': 0 } })
    refuse({ apiId: 'a9', code: 'ORD-9' })
    try {
      render(<OfflineBanner />)
      fireEvent.click(screen.getByRole('button', { name: "2 deliveries couldn't be sent" }))
      const [first, second] = [...document.querySelectorAll<HTMLElement>('.modal .od-section')]
      expect(first.textContent).toContain('ORD-1 · Kafe Diamond')
      expect(first.textContent).toContain('2 × Birra Peja (Damaged), 1 × XYZ-9 (Expired)')
      expect(first.textContent).toContain('3 × Arkë Peja, 4')
      expect(second.querySelector('.mono')!.parentElement!.textContent).toBe('ORD-9')
    } finally { Object.assign(current, saved) }
  })
})

describe('the crash screen: something thrown that is not an Error', () => {
  test('it is shown and reported as text', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    function Screen(): React.ReactNode { throw 'stock was undefined' }
    render(<ErrorBoundary><Screen /></ErrorBoundary>)
    expect(screen.getByText('stock was undefined')).toBeTruthy()
    expect(reportError).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'stock was undefined' }))
  })
})

describe('pull to refresh inside a list scrolled down', () => {
  test('a list that is not at its top scrolls instead of reloading', () => {
    const reload = vi.fn(async () => {})
    mzApp.current = { live: true, reload, user: null }
    render(<PullToRefresh />)
    const list = document.body.appendChild(document.createElement('div'))
    list.style.overflowY = 'auto'
    Object.defineProperty(list, 'scrollHeight', { value: 900 })
    Object.defineProperty(list, 'clientHeight', { value: 300 })
    list.scrollTop = 120
    const row = list.appendChild(document.createElement('p'))
    const touch = (type: string, y?: number) => {
      const e = new Event(type, { bubbles: true })
      Object.defineProperty(e, 'touches', { value: y == null ? [] : [{ clientY: y }] })
      act(() => { row.dispatchEvent(e) })
    }
    touch('touchstart', 100); touch('touchmove', 400); touch('touchend')
    expect(reload).not.toHaveBeenCalled()
    list.scrollTop = 0
    touch('touchstart', 100); touch('touchmove', 400); touch('touchend')
    expect(reload).toHaveBeenCalledTimes(1)
    list.remove()
  })
})

describe('the Magazin subscription: read-only before an invoice is known', () => {
  test('the Owner is told, with no invoice number', () => {
    render(<SubscriptionBanner owner billing={{ state: 'locked', dueOn: null, lockOn: null }} />)
    expect(screen.getByRole('alert').textContent).toMatch(/^Read-only: the Magazin invoice +is unpaid\./)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
