// @vitest-environment jsdom
// shop-prices.test.tsx — prices agreed with one shop, as the owner sets them
// (Businesses → Prices) and as the shop sees them in its catalog.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import type { Product, ShopPriceRow } from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { ShopPriceReport, ShopPricesDialog } from './shop-prices.tsx'
import { ClientCatalog } from './client-catalog.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const products = [
  { id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', price: 14.4, cat: 'Beer', stock: 50 },
  { id: 'p2', sku: 'UJE-001', name: 'Ujë Rugove 0.5L × 12', price: 3.6, cat: 'Water', stock: 50 },
] as Product[]
const row = (o: Partial<ShopPriceRow>): ShopPriceRow => ({ id: 's1', businessId: 'b1', businessName: 'Market Liria', productId: null, productName: null, listPrice: null, kind: 'pct', value: 3, endsOn: null, ...o })

describe('Prices dialog', () => {
  test('lists the shop\'s prices and saves a fixed price typed with a comma', async () => {
    mzApp.current = { live: true, reload: vi.fn() } as never
    vi.spyOn(api, 'shopPrices').mockResolvedValue([row({}), row({ id: 's2', productId: 'p2', productName: 'Ujë Rugove 0.5L × 12', listPrice: 3.6, kind: 'pct', value: 10, endsOn: '2026-12-31' })])
    const save = vi.spyOn(api, 'saveShopPrice').mockResolvedValue(row({}))
    render(<ShopPricesDialog biz={{ id: 'b1', name: 'Market Liria' }} products={products} onClose={() => {}} />)
    expect(await screen.findByText('every product without its own price')).toBeTruthy()
    expect(screen.getByText(/until/).textContent).toContain('2026')
    const fixed = screen.getByRole('button', { name: 'Fixed price' }) as HTMLButtonElement
    expect(fixed.disabled).toBe(true)                                  // a fixed price needs a product
    fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'p1' } })
    fireEvent.click(fixed)
    fireEvent.change(screen.getByPlaceholderText('14,4'), { target: { value: '13,50' } })
    expect(screen.getByText(/Birra Peja 0.5L × 20: .* → /)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ businessId: 'b1', productId: 'p1', kind: 'price', value: 13.5, endsOn: null }))
  })
  test('a price is removed', async () => {
    mzApp.current = { live: true } as never
    vi.spyOn(api, 'shopPrices').mockResolvedValueOnce([row({})]).mockResolvedValue([])
    const del = vi.spyOn(api, 'deleteShopPrice').mockResolvedValue({ ok: true })
    render(<ShopPricesDialog biz={{ id: 'b1', name: 'Market Liria' }} products={products} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the price for Whole catalog' }))
    await waitFor(() => expect(del).toHaveBeenCalledWith('s1'))
    expect(await screen.findByText('No special prices yet: this shop pays the catalog price.')).toBeTruthy()
  })
  test('the report lists the month\'s discount per shop, and hides when there is none', async () => {
    const report = vi.spyOn(api, 'shopPriceReport').mockResolvedValue({ from: '2026-10-01', to: '2026-10-31', total: 12.5, shops: [{ businessId: 'b1', businessName: 'Market Liria', prices: 2, orders: 3, discount: 12.5 }] })
    const { container, unmount } = render(<ShopPriceReport />)
    expect(await screen.findByText('Special prices this month')).toBeTruthy()
    expect(container.textContent).toContain('Market Liria')
    unmount()
    report.mockResolvedValue({ from: '2026-10-01', to: '2026-10-31', total: 0, shops: [] })
    const again = render(<ShopPriceReport />)
    await waitFor(() => expect(report).toHaveBeenCalledTimes(2))
    expect(again.container.textContent).toBe('')
  })
})

describe('the shop\'s catalog', () => {
  test('a product with the shop\'s own price shows it, with the catalog price struck through', () => {
    render(<ClientCatalog products={[{ ...products[0], ownPrice: 13 }, products[1]]} addToCart={() => {}} cart={[]} biz={{ tier: 'Gold' }} onOpenProduct={() => {}} />)
    expect(screen.getAllByText('Your price')).toHaveLength(1)
    const was = document.querySelector('.cat-card-was')!
    expect(was.tagName).toBe('S')
    expect(was.textContent).toMatch(/14[.,]40/)
  })
})
