// @vitest-environment jsdom
// owner-dashboard.test.tsx — the Owner's dashboard shows revenue without VAT (what is owed keeps it),
// its 30-day chart covers 30 distinct local days on the night the clocks change, and
// "Needs attention" lists the offline sample's low stock (products with a SKU and no id).
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { OwnerDashboard } from './app.tsx'

beforeAll(() => { process.env.TZ = 'Europe/Belgrade' })
afterEach(() => { cleanup(); vi.useRealTimers() })

const client = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#A8552B' }
const order = (id: string, stage: string, placedAt: string, lines: { qty: number; price: number; vat?: number }[]) => ({
  id, stage, placedAt, client, clientId: 'b1', total: lines.reduce((s, l) => s + l.qty * l.price, 0), lines: lines.map(l => ({ sku: 'A', name: 'Birra', ...l })),
})
const show = (orders: unknown[]) => render(<OwnerDashboard user={{ name: 'Agron', company: 'Dardania' }} businesses={[client]} employees={[]} products={[{ sku: 'A', cost: 8, vat: 18 }]} orders={orders} invoices={[]} onNav={() => {}} />)
const kpi = (label: string) => [...document.querySelectorAll('.kpi')].find(k => k.textContent!.includes(label))
const pipeline = () => document.querySelector('.pipe-list')!.textContent!

describe('revenue without VAT', () => {
  const now = '2026-10-12T10:00:00Z'
  const orders = () => [
    order('ORD-1', 'delivered', '2026-10-10T09:00:00Z', [{ qty: 10, price: 11.8, vat: 18 }]),                    // €118.00 → €100.00
    order('ORD-2', 'pending', '2026-10-11T09:00:00Z', [{ qty: 1, price: 10.8, vat: 8 }, { qty: 1, price: 5 }]),   // €15.80 → €10 + €4.24 (18% default)
    order('ORD-3', 'cancelled', '2026-10-11T09:00:00Z', [{ qty: 5, price: 100, vat: 18 }]),
  ]
  test('the tile, the chart total and the rankings are net; the open pipeline stays as ordered', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(now))
    show(orders())
    const tile = kpi('Revenue excl. VAT · 30 days')!
    expect(tile.querySelector('.kpi-val')!.textContent).toBe('€114')                 // 100 + 10 + 4.24, not 133.80
    expect(document.querySelector('.dcard-big')!.textContent).toBe('€114')
    expect(document.body.textContent).toContain('Revenue excl. VAT')
    expect(document.querySelector('.rank-item .tnum')!.textContent).toBe('€114')     // top customer
    expect(pipeline()).toContain('€16')                                               // pending: 15.80 with VAT
  })
  test('the margin tile still shows once there is revenue', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(now))
    show(orders())
    expect(kpi('Gross margin')!.querySelector('.kpi-val')!.textContent).not.toBe('—')
  })
})

describe('the 30-day chart', () => {
  test('on 30 Oct at 23:30 it runs from 1 Oct to 30 Oct (a 24-hour step back landed on 2 Oct)', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-30T22:30:00Z'))
    show([])
    expect([...document.querySelectorAll('.ac-ticks span')].map(s => s.textContent)).toEqual(['1 Oct', '8 Oct', '15 Oct', '22 Oct', '30 Oct'])
  })
})

describe('needs attention', () => {
  test('a low-stock product of the offline sample (a SKU, no id) is listed without a React key warning', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<OwnerDashboard user={{ name: 'Agron', company: 'Dardania' }} businesses={[client]} employees={[]} onNav={() => {}} orders={[]} invoices={[]}
      products={[{ sku: 'A', name: 'Birra', stock: 2, par: 10 }, { sku: 'B', name: 'Ujë', stock: 0, par: 10 }]} />)
    const rows = [...document.querySelectorAll('.att-row')].map(r => r.textContent)
    expect(rows).toEqual([expect.stringContaining('Ujë · out of stock'), expect.stringContaining('Birra · low stock')])
    expect(errors.mock.calls.filter(c => String(c[0]).includes('unique "key"'))).toEqual([])
    errors.mockRestore()
  })
})
