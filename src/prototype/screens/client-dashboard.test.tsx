// @vitest-environment jsdom
// client-dashboard.test.tsx — the shop's home page: cancelled orders are not spend or activity,
// they show as Cancelled in Recent orders, and "Time to reorder" counts days from the real order dates;
// its Reorder and Add buttons put the usual quantity, or one, in the cart. Orders
// with a server time, no time or an old one, a product no longer sold, Reorder last.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { registerToast } from '../runtime.ts'
import { ClientDashboard } from './client-dashboard.tsx'

const biz = { id: 'b1', name: 'Market Liria', tier: 'Gold' }
const product = { sku: 'VER-002', name: 'Verë e bardhë', cat: 'Wine', price: 20, stock: 100, reserved: 0 }
let n = 0
const order = (stage: string, total: number, placedAt: string, placed = 'Yesterday') => ({
  id: `ORD-${++n}`, clientId: 'b1', stage, total, items: 1, placed, placedAt, lines: [{ sku: 'VER-002', name: 'Verë', qty: 2, price: total / 2 }],
})
const show = (orders: unknown[]) => render(<ClientDashboard biz={biz} products={[product]} orders={orders} addToCart={() => {}} cart={[]} onNavigate={() => {}} onOpenProduct={() => {}} />)
const text = (sel: string) => document.querySelector(sel)!.textContent!
const kpi = (label: string) => [...document.querySelectorAll('.cdash-kpi')].find(k => k.textContent!.includes(label))!.textContent!

afterEach(() => { cleanup(); vi.useRealTimers(); n = 0 })

describe('cancelled orders', () => {
  test('are left out of the hero, the order count, active and the average', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    show([order('delivered', 100, '2026-10-01T09:00:00Z'), order('pending', 50, '2026-10-10T09:00:00Z'), order('cancelled', 400, '2026-10-11T09:00:00Z')])
    expect(text('.cdash-hero-body p')).toBe('2 orders · €150 spent')
    expect(kpi('Orders placed')).toContain('1 active · 1 delivered')
    expect(kpi('Orders placed')).toMatch(/Orders placed2/)
    expect(kpi('Average order')).toContain('€75')
    expect(kpi('Spend · last 4 weeks')).toContain('€150')
  })

  test('stay in Recent orders with a Cancelled pill (not an empty one)', () => {
    show([order('delivered', 100, '2026-10-01T09:00:00Z'), order('cancelled', 400, '2026-10-11T09:00:00Z')])
    const pills = [...document.querySelectorAll('.cdash-recent .pill')]
    expect(pills.map(p => p.textContent)).toEqual(['Cancelled', 'Delivered'])
    expect(pills[0].classList.contains('danger')).toBe(true)
  })
})

describe('Time to reorder', () => {
  test('counts days from the order dates, not from the label ("12 Aug" was read as 2001)', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    show([order('delivered', 40, '2026-08-12T09:00:00Z', '12 Aug'), order('delivered', 40, '2026-08-26T09:00:00Z', '26 Aug'), order('delivered', 40, '2026-09-09T09:00:00Z', '9 Sep')])
    const sub = text('.reorder-card .sub')
    expect(sub).toBe('You usually order every 14 days · last 33 days ago · ×2')
  })

  test('a cancelled order is not part of the rhythm, and one order is no rhythm', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    show([order('delivered', 40, '2026-08-12T09:00:00Z'), order('cancelled', 40, '2026-09-30T09:00:00Z')])
    expect(document.querySelector('.cdash-predict')).toBeNull()
  })
})

describe('orders the page reads in other ways', () => {
  test('a server time with no zone, an order with no time, one too old for the chart, a product no longer sold; the next delivery being picked; Reorder last', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    const gone = (placedAt: string | null) => ({ ...order('delivered', 30, placedAt as string), lines: [{ sku: 'GONE-1', name: 'Lëng i vjetër', qty: 3, price: 10 }] })
    const add = vi.fn()
    render(<ClientDashboard biz={biz} products={[product]} addToCart={add} cart={[]} onNavigate={() => {}} onOpenProduct={() => {}}
      orders={[order('delivered', 40, '2026-01-05T09:00:00Z'), gone('2026-09-01 09:00:00'), gone(null), gone('2026-09-20 09:00:00'), order('picking', 60, '2026-10-11 08:00:00')]} />)
    expect(kpi('Spend · last 4 weeks')).toContain('€90')                    // the order with no time, and the one in January, are not in the chart
    expect(document.querySelector('.cdash-hero-side')!.textContent).toContain('Being picked at the warehouse')
    expect(document.body.textContent).toContain('Other')                   // a product no longer sold counts as Other
    expect(document.querySelector('.cdash-predict')).toBeNull()            // and is never suggested again
    fireEvent.click([...document.querySelectorAll<HTMLButtonElement>('.cdash-hero-cta button')].find((b) => b.textContent!.includes('Reorder last'))!)
    expect(add).toHaveBeenCalledWith('VER-002', 2)
  })
  test('without a cart to add to, Reorder last does nothing', () => {
    render(<ClientDashboard biz={biz} products={[product]} cart={[]} onNavigate={() => {}} onOpenProduct={() => {}} orders={[order('delivered', 40, '2026-10-01T09:00:00Z')]} />)
    expect(() => fireEvent.click([...document.querySelectorAll<HTMLButtonElement>('.cdash-hero-cta button')].find((b) => b.textContent!.includes('Reorder last'))!)).not.toThrow()
  })
})

describe('from the home page into the cart', () => {
  test('Reorder adds the usual quantity and says so; Add on a frequent product adds one; neither opens the product', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-12T10:00:00Z'))
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    const add = vi.fn(), openProduct = vi.fn()
    render(<ClientDashboard biz={biz} products={[product]} addToCart={add} cart={[]} onNavigate={() => {}} onOpenProduct={openProduct}
      orders={[order('delivered', 40, '2026-08-12T09:00:00Z'), order('delivered', 40, '2026-08-26T09:00:00Z'), order('delivered', 40, '2026-09-09T09:00:00Z')]} />)
    fireEvent.click(document.querySelector('.reorder-card .btn-accent')!)
    expect(add).toHaveBeenLastCalledWith('VER-002', 2)
    expect(said).toEqual(['2× Verë e bardhë added to cart'])
    fireEvent.click(document.querySelector('.cdash-freq-add')!)
    expect(add).toHaveBeenLastCalledWith('VER-002', 1)
    expect(openProduct).not.toHaveBeenCalled()
    off()
  })
})
