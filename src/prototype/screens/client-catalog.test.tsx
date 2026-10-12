// @vitest-environment jsdom
// client-catalog.test.tsx — the shop's catalog shows what it can order (on hand less reserved),
// and deals follow the shop's own calendar day, as the cart does.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ClientCatalog, ProductDrawer } from './client-catalog.tsx'

beforeAll(() => { process.env.TZ = 'Europe/Belgrade' })
afterEach(() => { cleanup(); vi.useRealTimers() })

const biz = { id: 'b1', tier: 'Gold' }
const p = (over: Record<string, unknown>) => ({ id: 'p1', sku: 'VER-002', name: 'Verë e bardhë', cat: 'Wine', price: 22.8, stock: 160, reserved: 2, ...over })
const catalog = (products: unknown[], promos: unknown[] = []) =>
  render(<ClientCatalog products={products} addToCart={() => {}} cart={[]} biz={biz} onOpenProduct={() => {}} promos={promos as never} />)
const card = () => document.querySelector('.cat-card')!

describe('stock on the cards', () => {
  test('low stock counts what is reserved: 25 on hand, 10 reserved is "Low · 15 left"', () => {
    catalog([p({ stock: 25, reserved: 10 })])
    expect(card().textContent).toContain('Low · 15 left')
    expect(card().textContent).toContain('Low stock')
  })
  test('plenty available is In stock, with no low badge', () => {
    catalog([p({})])
    expect(card().textContent).toContain('In stock')
    expect(card().textContent).not.toContain('left')
  })
  test('everything reserved is Out of stock, cannot be added, and drops out of the In stock filter', () => {
    catalog([p({ stock: 6, reserved: 6 }), p({ id: 'p2', sku: 'X-2', name: 'Other', stock: 50, reserved: 0 })])
    const first = [...document.querySelectorAll('.cat-card')].find(c => c.textContent!.includes('Verë'))!
    expect(first.textContent).toContain('Out of stock')
    expect(first.textContent).not.toContain('In stock')
    expect((first.querySelector('.cat-card-add') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'In stock' }))
    expect(document.querySelectorAll('.cat-card')).toHaveLength(1)
  })
})

describe('the product drawer', () => {
  const drawer = (product: unknown) => render(<ProductDrawer product={product as never} onClose={() => {}} addToCart={() => {}} cart={[]} products={[]} orders={[]} biz={biz} onOpenProduct={() => {}} />)
  test('says how many are available, not how many are on hand', () => {
    drawer(p({}))
    expect(document.querySelector('.pdrawer-stock')!.textContent).toBe('In stock158 available')
  })
  test('low and out of stock use the available number', () => {
    drawer(p({ stock: 12, reserved: 2 }))
    expect(document.querySelector('.pdrawer-stock')!.textContent).toBe('Low stock10 available')
    cleanup()
    drawer(p({ stock: 3, reserved: 3 }))
    expect(document.querySelector('.pdrawer-stock')!.textContent).toBe('Out of stock0 available')
  })
})

describe('deals on the shop\'s own day', () => {
  const promo = (over: Record<string, unknown>) => ({ id: 'd1', name: 'Deal', productId: 'p1', category: null, tier: null, minQty: 1, discountPct: 10, tiers: [], startsOn: null, endsOn: null, active: true, ...over })
  // 00:30 on 12 Oct in Kosovo is still 11 Oct in UTC
  const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }

  test('a deal that starts today shows its badge from 00:00', () => {
    at('2026-10-11T22:30:00Z')
    catalog([p({})], [promo({ startsOn: '2026-10-12' })])
    expect(document.querySelector('.cat-card-promo')!.textContent).toBe('−10%')
  })
  test('a deal that ended yesterday is gone from 00:00', () => {
    at('2026-10-11T22:30:00Z')
    catalog([p({})], [promo({ endsOn: '2026-10-11' })])
    expect(document.querySelector('.cat-card-promo')).toBeNull()
  })
})
