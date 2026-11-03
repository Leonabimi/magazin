// @vitest-environment jsdom
// owner-dashboard.test.tsx — the Owner's dashboard shows revenue without VAT (what is owed keeps it),
// its 30-day chart covers 30 distinct local days on the night the clocks change, and
// "Needs attention" lists the offline sample's low stock (products with a SKU and no id);
// a margin without every cost is an estimate; the change against the previous 30 days;
// shops to call (with their phone); the pipeline goes to Orders or Dispatch; the activity
// that fails to load is left empty; the greeting by time of day, revenue down and a
// thin margin flagged, company details missing.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../api.ts'
import { mzApp } from './runtime.ts'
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

describe('more of the dashboard', () => {
  afterEach(() => { vi.restoreAllMocks(); mzApp.current = null })
  const DAY = 86_400_000
  test('margin estimated when a product has no cost; change against the previous 30 days; shops to call; the pipeline links', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    const now = Date.parse('2026-10-12T10:00:00Z')
    const at = (d: number) => new Date(now - d * DAY).toISOString()
    const ylli = { id: 'b2', name: 'Market Ylli', city: 'Gjilan', color: '#543', phone: '+383 44 123 456' }
    const orders = [
      order('ORD-1', 'delivered', at(5), [{ qty: 10, price: 11.8, vat: 18 }]),
      order('ORD-2', 'delivered', at(40), [{ qty: 5, price: 11.8, vat: 18 }]),
      ...[90, 76, 62, 48].map((d, i) => ({ ...order(`ORD-Y${i}`, 'delivered', at(d), [{ qty: 1, price: 10 }]), clientId: 'b2', client: ylli })),
      order('ORD-D', 'delivery', at(1), [{ qty: 1, price: 10 }]),
    ]
    const nav = vi.fn()
    render(<OwnerDashboard user={{ name: 'Agron Berisha', company: 'Dardania' }} businesses={[client, ylli]} employees={[]} products={[{ sku: 'A', vat: 18 }]} orders={orders} invoices={[]} onNav={nav} />)
    expect(kpi('Gross margin (est.)')!.textContent).toContain('some products have no cost price')
    expect(kpi('Revenue excl. VAT · 30 days')!.textContent).toMatch(/vs previous 30 days/)
    expect(screen.getByRole('link', { name: /Call/ }).getAttribute('href')).toBe('tel:+38344123456')
    const rows = [...document.querySelectorAll<HTMLElement>('.pipe-row')]
    fireEvent.click(rows.find((r) => r.textContent!.includes('Out for delivery'))!)
    fireEvent.click(rows.find((r) => r.textContent!.includes('Pending'))!)
    expect(nav.mock.calls.map((c) => c[0])).toEqual(['deliveries', 'orders'])
  })

  test('a greeting for the time of day; a name not given; revenue down on the previous 30 days and a thin margin are flagged', () => {
    const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }
    const now = Date.parse('2026-10-12T16:00:00Z')
    const ago = (d: number) => new Date(now - d * DAY).toISOString()
    const thin = [{ sku: 'A', cost: 11.5, vat: 18 }]                       // sold at 11.80 with VAT: almost no margin
    const greet = () => document.querySelector('.page-hd h1')!.textContent
    at('2026-10-12T06:00:00Z')
    render(<OwnerDashboard user={{ name: '', company: 'Dardania' }} businesses={[client]} employees={[]} products={thin} orders={[]} invoices={[]} onNav={() => {}} />)
    expect(greet()).toBe('Good morning, ')
    cleanup()
    at('2026-10-12T19:00:00Z')
    render(<OwnerDashboard user={{ name: 'Agron', company: 'Dardania' }} businesses={[client]} employees={[]} products={thin}
      orders={[order('ORD-1', 'delivered', ago(5), [{ qty: 1, price: 11.8, vat: 18 }]), order('ORD-2', 'delivered', ago(40), [{ qty: 10, price: 11.8, vat: 18 }])]} invoices={[]} onNav={() => {}} />)
    expect(greet()).toBe('Good evening, Agron')
    expect(kpi('Revenue excl. VAT · 30 days')!.querySelector('.kpi-val')!.className).toContain('is-warn')
    expect(kpi('Gross margin')!.textContent).toContain('review pricing')
  })

  test('live: details missing are asked for; leaving before they load changes nothing', async () => {
    mzApp.current = { live: true, reload: async () => {}, user: null } as never
    let answer!: (w: unknown) => void
    vi.spyOn(api, 'workspace').mockReturnValueOnce(new Promise((r) => { answer = r }) as never).mockResolvedValue({ name: 'Dardania', vat_id: null, address: '' } as never)
    vi.spyOn(api, 'activity').mockResolvedValue([] as never)
    const { unmount } = render(<OwnerDashboard isLive user={{ name: 'Agron', company: 'Dardania' }} businesses={[client]} employees={[]} products={[]} orders={[]} invoices={[]} onNav={() => {}} />)
    unmount()
    answer({ name: 'Dardania', vat_id: '811', address: 'Prishtinë' })
    render(<OwnerDashboard isLive user={{ name: 'Agron', company: 'Dardania' }} businesses={[client]} employees={[]} products={[]} orders={[]} invoices={[]} onNav={() => {}} />)
    await waitFor(() => expect(api.workspace).toHaveBeenCalledTimes(2))
    expect(document.querySelector('.page-hd .sub')!.textContent).toContain('Finish setting up to start taking orders.')
  })

  test('live: the company details checked; recent activity that will not load is left empty', async () => {
    mzApp.current = { live: true, reload: async () => {}, user: null } as never
    vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania', vat_id: '811', address: 'Prishtinë' } as never)
    const activity = vi.spyOn(api, 'activity').mockRejectedValue(new Error('offline'))
    render(<OwnerDashboard isLive user={{ name: 'Agron', company: 'Dardania' }} businesses={[client]} employees={[]} products={[]} orders={[]} invoices={[]} onNav={() => {}} />)
    await waitFor(() => expect(activity).toHaveBeenCalled())
    expect(screen.queryByText(/Add your address and tax ID/)).toBeNull()
  })
})
