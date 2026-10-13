// @vitest-environment jsdom
// client-catalog.test.tsx — the shop's product drawer: stock state, specs,
// order history, related products and adding a chosen quantity to the cart.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ProductDrawer } from './client-catalog.tsx'

const prod = (over = {}) => ({ sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', cat: 'Beer', brand: 'Birra Peja', unit: 'case', volume: '0.5L', unitsPerCase: 20, minOrder: 1, price: 14.4, vat: 18, stock: 406, ...over })
const other = prod({ sku: 'BIR-002', name: 'Birra Peja Dark 0.33L × 24', price: 17.5 })

function open(product, { orders = [], cart = [] } = {}) {
  const addToCart = vi.fn(), onClose = vi.fn(), onOpenProduct = vi.fn()
  render(<ProductDrawer product={product} products={[product, other]} orders={orders} cart={cart} biz={{ id: 'b1' }}
    addToCart={addToCart} onClose={onClose} onOpenProduct={onOpenProduct} />)
  return { addToCart, onClose, onOpenProduct }
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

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
