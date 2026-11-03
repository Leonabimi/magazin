// @vitest-environment jsdom
// improvements.test.tsx — the app-wide pieces: toasts (Undo, an action, closing,
// going away by themselves), the activity feed (the workspace's log when live,
// sample entries offline, how long ago), the command palette's keys and
// results, and the Owner's weekly recap.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ActivityFeedDrawer, CommandPalette, ToastHost, WeeklyRecap } from './improvements.tsx'
import { activity, mzApp, registerCommandPalette, toast } from './runtime.ts'
import api from '../api.ts'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); mzApp.current = null })

describe('toasts', () => {
  test('a message with Undo, one with an action, closing one, and the rest going away by themselves', () => {
    vi.useFakeTimers()
    render(<ToastHost />)
    const undo = vi.fn(), reload = vi.fn()
    act(() => { toast('Product removed', { kind: 'warn', undo }) })
    act(() => { toast('A new version is ready', { action: { label: 'Reload', fn: reload }, ttl: 60_000 }) })
    act(() => { toast('Saved', { kind: 'ok' }) })
    expect(document.querySelectorAll('.toast')).toHaveLength(3)
    expect(document.querySelector('.toast-warn')!.textContent).toContain('Product removed')

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(undo).toHaveBeenCalled()
    expect(screen.queryByText('Product removed')).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[1])
    expect(screen.queryByText('Saved')).toBeNull()
    // After 5 s the usual ones are gone; one with a longer ttl stays.
    act(() => { toast('Order approved') })
    act(() => { vi.advanceTimersByTime(5000) })
    expect(screen.queryByText('Order approved')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalled()
    expect(document.querySelectorAll('.toast')).toHaveLength(0)
  })
})

describe('the activity feed', () => {
  test('offline: what happened on this device first, then sample entries; closes', () => {
    const onClose = vi.fn()
    const { rerender } = render(<ActivityFeedDrawer open={false} onClose={onClose} />)
    act(() => { activity('Order ORD-1 approved', 'ok', 'Arta') })
    rerender(<ActivityFeedDrawer open onClose={onClose} />)
    const items = [...document.querySelectorAll('.act-item')].map((e) => e.textContent)
    expect(items[0]).toContain('Order ORD-1 approved')
    expect(items[0]).toContain('Arta · just now')
    expect(items.length).toBe(6)
    expect(items[2]).toContain('17 min ago')
    fireEvent.click(document.querySelector('.drw-back')!)
    expect(onClose).toHaveBeenCalled()
  })

  test('live: the workspace log, its severity as colour, how long ago or the date', async () => {
    mzApp.current = { live: true, reload: async () => {}, user: null }
    const now = Date.now()
    vi.spyOn(api, 'activity').mockResolvedValue([
      { id: 'a1', message: 'Order ORD-30157 approved', kind: 'order.approved', severity: 'info', actor_name: 'Arta', at: new Date(now - 5 * 60_000).toISOString() },
      { id: 'a2', message: '', kind: 'standing.skipped', severity: 'warning', actor_name: null, at: new Date(now - 3 * 3600_000).toISOString() },
      { id: 'a3', message: 'Payment failed', kind: 'x', severity: 'critical', actor_name: 'System', at: '2026-01-15T10:00:00Z' },
    ])
    render(<ActivityFeedDrawer open onClose={() => {}} />)
    expect(screen.getByText('Loading activity…')).toBeTruthy()
    await screen.findByText('Order ORD-30157 approved')
    const items = [...document.querySelectorAll('.act-item')]
    expect(items.map((e) => e.querySelector('.act-dot')!.className)).toEqual(['act-dot act-info', 'act-dot act-warn', 'act-dot act-danger'])
    expect(items[0].textContent).toContain('Arta · 5 min ago')
    expect(items[1].textContent).toContain('standing.skipped')        // no message: the kind
    expect(items[1].textContent).toContain('3 h ago')
    expect(items[2].textContent).toContain('15 Jan 2026')
  })

  test('live with nothing logged yet', async () => {
    mzApp.current = { live: true, reload: async () => {}, user: null }
    vi.spyOn(api, 'activity').mockResolvedValue([])
    render(<ActivityFeedDrawer open onClose={() => {}} />)
    await screen.findByText('No activity yet')
  })
})

describe('the command palette', () => {
  const props = {
    businesses: [{ id: 'b1', name: 'Kafe Liria', city: 'Prishtinë', tier: 'Gold' }],
    products: [{ name: 'Ujë Rugove 0.5L', sku: 'RUG-05', price: 3.6 }],
    employees: [{ name: 'Arta Krasniqi', role: 'manager', email: 'arta@dardania.test' }],
    orders: [{ id: 'ORD-30101', stage: 'cancelled', client: { name: 'Kafe Liria' } }],
  }

  test('Ctrl+K or ⌘+K asks for it', () => {
    const toggle = vi.fn()
    const off = registerCommandPalette(toggle)
    render(<CommandPalette open={false} onClose={() => {}} />)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(window, { key: 'K', metaKey: true })
    fireEvent.keyDown(window, { key: 'k' })
    expect(toggle).toHaveBeenCalledTimes(2)
    off?.()
  })

  test('accent-free search over products and people; arrows, Enter, Escape, mouse', () => {
    const nav = vi.fn(), onClose = vi.fn()
    render(<CommandPalette open onClose={onClose} onNavigate={nav} {...props} />)
    const input = screen.getByPlaceholderText('Search orders, businesses, SKUs, employees, or jump to…')
    fireEvent.change(input, { target: { value: 'uje' } })
    expect(screen.getByText('RUG-05 · €3.60')).toBeTruthy()
    fireEvent.change(input, { target: { value: 'liria' } })
    const rows = () => [...document.querySelectorAll('.cmd-row')]
    expect(rows().map((r) => r.querySelector('.cmd-lbl')!.textContent)).toEqual(['Kafe Liria', 'ORD-30101'])
    expect(rows()[1].textContent).toContain('Kafe Liria · Cancelled')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })              // stays on the last
    expect(rows()[1].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'ArrowUp' })                // and on the first
    expect(rows()[0].getAttribute('aria-selected')).toBe('true')
    fireEvent.mouseEnter(rows()[1])
    expect(rows()[1].getAttribute('aria-selected')).toBe('true')

    fireEvent.change(input, { target: { value: 'arta' } })
    expect(screen.getByText('Employee')).toBeTruthy()
    fireEvent.click(rows()[0])
    expect(nav).toHaveBeenLastCalledWith('employees')
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.change(input, { target: { value: 'zzzz' } })
    expect(screen.getByText('No matches for “zzzz”')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter' })                  // nothing to open
    expect(nav).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})

describe('the weekly recap', () => {
  const DAY = 86_400_000
  const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString()
  const liria = { id: 'b1', name: 'Kafe Liria', city: 'Prishtinë' }
  const ari = { id: 'b2', name: 'Hotel Ari', city: 'Gjakovë', phone: '+383 44 111 222' }
  const order = (id: string, client: typeof liria, stage: string, days: number, price: number) =>
    ({ id, stage, placedAt: ago(days), client, clientId: client.id, total: price, lines: [{ sku: 'A', qty: 1, price, vat: 18 }] })

  test('revenue without VAT, the top client, low stock, orders stuck 2+ days, clients gone quiet', () => {
    const onClose = vi.fn()
    render(<WeeklyRecap open onClose={onClose} businesses={[liria, ari]}
      products={[{ sku: 'A', name: 'Birra Peja', stock: 3, par: 10 }, { sku: 'B', name: 'Ujë', stock: 50, par: 10 }]}
      orders={[order('ORD-1', liria, 'delivered', 1, 118), order('ORD-2', liria, 'picking', 3, 59), order('ORD-3', liria, 'cancelled', 1, 1000), order('ORD-4', ari, 'delivered', 20, 50)]} />)
    const kpi = (label: string) => [...document.querySelectorAll('.recap-kpi')].find((k) => k.textContent!.includes(label))!.querySelector('.val')!.textContent
    expect(kpi('Revenue excl. VAT (7d)')).toBe('€150')          // (118 + 59) without 18% VAT
    expect(kpi('Orders (7d)')).toBe('2')
    expect(kpi('Ordering clients')).toBe('1 / 2')
    expect(kpi('Low-stock SKUs')).toBe('1')
    expect(screen.getByText('Kafe Liria — €150 excl. VAT')).toBeTruthy()
    expect(document.querySelector('.recap')!.textContent).toContain('Low stock: Birra Peja — 3 on hand · par 10')
    expect(document.querySelector('.recap')!.textContent).toContain('Open 2+ days: ORD-2 — Kafe Liria, Picking')
    expect(screen.getByText('Hotel Ari · Gjakovë · +383 44 111 222')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalled()
  })

  test('a quiet week says so', () => {
    render(<WeeklyRecap open onClose={() => {}} businesses={[liria]} products={[]} orders={[order('ORD-9', liria, 'delivered', 2, 10)]} />)
    expect(screen.getByText('All clear this week.')).toBeTruthy()
    expect(screen.getByText('Every client has ordered in the last two weeks.')).toBeTruthy()
    cleanup()
    render(<WeeklyRecap open onClose={() => {}} businesses={[]} products={[]} orders={[]} />)
    expect(screen.getByText('No orders in the last 7 days.')).toBeTruthy()
  })
})
