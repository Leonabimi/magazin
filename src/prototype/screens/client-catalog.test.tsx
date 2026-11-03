// @vitest-environment jsdom
// client-catalog.test.tsx — the shop's catalog shows what it can order (on hand less reserved),
// and deals follow the shop's own calendar day, as the cart does. The product drawer: stock state,
// specs, order history, related products and adding a chosen quantity to the cart.
// Scanning (or typing) a code, sorting, favourites, and nothing matching.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ClientCatalog, ProductDrawer } from './client-catalog.tsx'

beforeAll(() => { process.env.TZ = 'Europe/Belgrade' })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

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
    expect(document.querySelector('.pdrawer-stock')!.textContent).toBe('In stock · 158 available')
  })
  test('low and out of stock use the available number', () => {
    drawer(p({ stock: 12, reserved: 2 }))
    expect(document.querySelector('.pdrawer-stock')!.textContent).toBe('Low stock · 10 available')
    cleanup()
    drawer(p({ stock: 3, reserved: 3 }))
    expect(document.querySelector('.pdrawer-stock')!.textContent).toBe('Out of stock')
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

describe('finding products', () => {
  const shelf = [
    p({ id: 'a', sku: 'BIR-001', name: 'Birra Peja', cat: 'Beer', price: 14.4, barcode: '3870000000017' }),
    p({ id: 'b', sku: 'UJE-001', name: 'Ujë Rugove', cat: 'Water', price: 3.6 }),
    p({ id: 'c', sku: 'VER-002', name: 'Verë e bardhë', cat: 'Wine', price: 22.8 }),
  ]
  const names = () => [...document.querySelectorAll('.cat-card')].map((c) => c.querySelector('.cat-card-name, h4, b')?.textContent ?? '')
  test('a scanned or typed code adds one to the cart; a code nothing has says so', () => {
    const addToCart = vi.fn()
    render(<ClientCatalog products={shelf} addToCart={addToCart} cart={[]} biz={biz} onOpenProduct={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Scan barcodes' }))
    const code = screen.getByPlaceholderText('Scan, or type and press Enter')
    fireEvent.change(code, { target: { value: '3870000000017' } })
    fireEvent.submit(code.closest('form')!)
    expect(addToCart).toHaveBeenCalledWith('BIR-001', 1)
    expect(screen.getByRole('status').textContent).toBe('Birra Peja — added to the cart')
    fireEvent.change(code, { target: { value: '000' } })
    fireEvent.submit(code.closest('form')!)
    expect(screen.getByRole('status').textContent).toBe('No product with the code 000')
    expect(addToCart).toHaveBeenCalledTimes(1)
  })
  test('sorted by name and by price high to low; favourites only; nothing matching says so', () => {
    render(<ClientCatalog products={shelf} addToCart={() => {}} cart={[]} biz={biz} onOpenProduct={() => {}} />)
    const sort = document.querySelector('.cat-sort select') as HTMLSelectElement
    fireEvent.change(sort, { target: { value: 'price-desc' } })
    expect(document.querySelector('.cat-card')!.textContent).toContain('Verë e bardhë')
    fireEvent.change(sort, { target: { value: 'name' } })
    expect(document.querySelector('.cat-card')!.textContent).toContain('Birra Peja')
    void names
    const heart = (i: number) => document.querySelectorAll<HTMLElement>('.cat-card button[aria-pressed]')[i]
    fireEvent.click(heart(1))
    fireEvent.click(screen.getByRole('button', { name: /^Favorites/ }))
    expect(document.querySelectorAll('.cat-card')).toHaveLength(1)
    fireEvent.click(heart(0))                                       // un-favourited: nothing left to show
    expect(screen.getByText('Nothing matches')).toBeTruthy()
  })
})

const prod = (over = {}) => ({ sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', cat: 'Beer', brand: 'Birra Peja', unit: 'case', volume: '0.5L', unitsPerCase: 20, minOrder: 1, price: 14.4, vat: 18, stock: 406, ...over })
const other = prod({ sku: 'BIR-002', name: 'Birra Peja Dark 0.33L × 24', price: 17.5 })

function open(product, { orders = [], cart = [] } = {}) {
  const addToCart = vi.fn(), onClose = vi.fn(), onOpenProduct = vi.fn()
  render(<ProductDrawer product={product} products={[product, other]} orders={orders} cart={cart} biz={{ id: 'b1' }}
    addToCart={addToCart} onClose={onClose} onOpenProduct={onOpenProduct} />)
  return { addToCart, onClose, onOpenProduct }
}

describe('product drawer', () => {
  test('shows the product, its specs and stock', () => {
    open(prod())
    expect(screen.getByRole('dialog', { name: 'Birra Peja 0.5L × 20' })).toBeTruthy()
    expect(screen.getByText('BIR-001')).toBeTruthy()
    expect(screen.getByText('In stock · 406 available')).toBeTruthy()
    expect(screen.getByText('20 units')).toBeTruthy()
    expect(screen.getByText('Birra Peja')).toBeTruthy()
  })
  test('low and out of stock are marked', () => {
    open(prod({ stock: 5 }))
    expect(document.querySelector('.pdrawer-stock.low')?.textContent).toBe('Low stock · 5 available')
    cleanup()
    open(prod({ stock: 0 }))
    expect(document.querySelector('.pdrawer-stock.out')?.textContent).toBe('Out of stock')
  })
  test('the shop\'s own order history appears once it has ordered', () => {
    open(prod(), { orders: [{ clientId: 'b1', placed: '09:10', lines: [{ sku: 'BIR-001', qty: 3 }] }] })
    expect(screen.getByText('Ordered 3× before')).toBeTruthy()
    expect(screen.getByText('Your order history')).toBeTruthy()
    expect(screen.getByText('09:10')).toBeTruthy()
  })
  test('adds the chosen quantity and closes; the total follows the quantity', () => {
    const { addToCart, onClose } = open(prod())
    const minus = screen.getByLabelText('−') as HTMLButtonElement
    expect(minus.disabled).toBe(true)                            // never below one
    fireEvent.click(screen.getByLabelText('+'))
    fireEvent.click(screen.getByLabelText('+'))
    expect(document.querySelector('.pdrawer-foot-total')?.textContent).toContain('43')
    fireEvent.click(screen.getByRole('button', { name: /^Add to cart.*43/ }))
    expect(addToCart).toHaveBeenCalledWith('BIR-001', 3)
    expect(onClose).toHaveBeenCalled()
  })
  test('related products open, or go straight into the cart', () => {
    const { addToCart, onOpenProduct } = open(prod())
    fireEvent.click(screen.getByText('Birra Peja Dark 0.33L × 24'))
    expect(onOpenProduct).toHaveBeenCalledWith(other)
    fireEvent.click(screen.getAllByLabelText('Add to cart')[0])
    expect(addToCart).toHaveBeenCalledWith('BIR-002', 1)
  })
  test('Escape and the close button both close it', () => {
    const { onClose } = open(prod())
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByLabelText('Close'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('favorites', () => {
  test('the heart marks a product (pressed, counted on the Favorites filter) and unmarks it, without opening it', () => {
    const openProduct = vi.fn()
    render(<ClientCatalog products={[p({}), p({ id: 'p2', sku: 'UJE-001', name: 'Ujë' })]} addToCart={() => {}} cart={[]} biz={biz} onOpenProduct={openProduct} promos={[]} />)
    const heart = screen.getAllByRole('button', { name: 'Favorite' })[0]
    expect(heart.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(heart)
    expect(heart.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /Favorites 1/ })).toBeTruthy()
    fireEvent.click(heart)
    expect(heart.getAttribute('aria-pressed')).toBe('false')
    expect(openProduct).not.toHaveBeenCalled()
  })
})
