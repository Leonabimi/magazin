// @vitest-environment jsdom
// analytics.test.tsx — Analytics shows revenue without VAT in every figure, and year to date
// starts at midnight on 1 January on the device's clock, not in UTC.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AnalyticsScreen } from './analytics.tsx'

beforeAll(() => { process.env.TZ = 'Europe/Belgrade' })
afterEach(() => { cleanup(); vi.useRealTimers() })

const client = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#A8552B' }
const order = (id: string, placedAt: string, qty: number, price: number, vat?: number) => ({
  id, stage: 'delivered', placedAt, client, items: qty, total: qty * price, lines: [{ sku: 'A', name: 'Birra', qty, price, ...(vat != null ? { vat } : {}) }],
})
const show = (orders: unknown[]) => render(<AnalyticsScreen orders={orders} products={[{ sku: 'A', name: 'Birra', cat: 'Beer' }]} businesses={[client]} />)
const tile = (label: string) => [...document.querySelectorAll('.kpi')].find(k => k.querySelector('.kpi-lbl')!.textContent === label)!.querySelector('.kpi-val')!.textContent
const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }

describe('without VAT', () => {
  test('revenue, average basket, top lists and category mix are net; labels say so', () => {
    at('2026-10-12T10:00:00Z')
    show([order('ORD-1', '2026-10-10T09:00:00Z', 10, 11.8, 18), order('ORD-2', '2026-10-11T09:00:00Z', 2, 10.8, 8)])
    expect(tile('Revenue excl. VAT')).toBe('€120')            // 100 + 20, not 139.6
    expect(tile('Avg basket excl. VAT')).toBe('€60')
    const text = document.body.textContent!
    expect(text).toContain('by revenue excl. VAT')
    expect(text).toContain('Revenue excl. VAT per day')
    expect(document.querySelector('.cat-mix text')!.textContent).toBe('€120')
    expect([...document.querySelectorAll('.rank-row .tnum')].map(e => e.textContent)).toEqual(['€120', '€120'])
  })
  test('goods given back at delivery and orders whose invoice was cancelled are not revenue', () => {
    at('2026-10-12T10:00:00Z')
    const kept = order('ORD-1', '2026-10-10T09:00:00Z', 10, 11.8, 18)
    kept.lines[0] = { ...kept.lines[0], returned: 4 } as typeof kept.lines[0]
    show([kept, { ...order('ORD-2', '2026-10-11T09:00:00Z', 5, 11.8, 18), invoiceCancelled: true }])
    expect(tile('Revenue excl. VAT')).toBe('€60')             // 6 kept × €10; the cancelled invoice adds nothing
    expect(document.querySelector('.cat-mix text')!.textContent).toBe('€60')
  })
  test('a line with no rate uses the standard rate', () => {
    at('2026-10-12T10:00:00Z')
    show([order('ORD-1', '2026-10-10T09:00:00Z', 1, 11.8)])
    expect(tile('Revenue excl. VAT')).toBe('€10')
  })
})

describe('year to date', () => {
  test('starts at local midnight on 1 January: 00:30 that morning counts, 31 Dec does not', () => {
    at('2027-01-01T08:00:00Z')
    show([order('ORD-1', '2026-12-31T23:30:00Z', 1, 11.8, 18), order('ORD-2', '2026-12-31T22:30:00Z', 5, 11.8, 18)])   // 00:30 and 23:30 local
    fireEvent.click(screen.getByRole('button', { name: 'YTD' }))
    expect(tile('Orders')).toBe('1')
    expect(tile('Revenue excl. VAT')).toBe('€10')
    expect(document.querySelector('.page-hd .sub, .page-head .sub')?.textContent ?? document.body.textContent).toContain('1 Jan 2027')
  })
  test('in the first hour of the year it is already the new year (UTC still says last year)', () => {
    at('2026-12-31T23:40:00Z')                                  // 00:40 on 1 Jan in Kosovo
    show([order('ORD-1', '2026-06-01T09:00:00Z', 1, 11.8, 18)])
    fireEvent.click(screen.getByRole('button', { name: 'YTD' }))
    expect(tile('Orders')).toBe('0')
  })
})
