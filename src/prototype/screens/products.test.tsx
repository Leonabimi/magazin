// @vitest-environment jsdom
// products.test.tsx — the product form: the cost is entered without VAT and
// the sale price with it, so the margin preview takes the VAT out of the price.
// What goods cost us is for fin.view: warehouse staff edit products without it.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { mzApp } from '../runtime.ts'
import { ProductForm, ProductsScreen } from './products.tsx'

afterEach(() => { cleanup(); mzApp.current = null })

// A signed-in person, as GET /me describes them (backend/src/permissions.ts).
const signIn = (permissions: string[]) => { mzApp.current = { live: true, reload: async () => {}, user: { live: true, type: 'staff', permissions } } }
const WAREHOUSE = ['inv.view', 'inv.edit', 'inv.receive', 'inv.adjust', 'inv.move', 'ord.view', 'log.view']
const MANAGER = ['inv.view', 'inv.edit', 'inv.receive', 'ord.view', 'ord.create', 'fin.view', 'log.view']

const preview = (label: string) => screen.getByText(label).nextElementSibling!.textContent

describe('product form', () => {
  test('labels say which price has VAT; the margin preview works without VAT', () => {
    const onSubmit = vi.fn()
    render(<ProductForm initial={null} onSubmit={onSubmit} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Birra Peja 0.5L × 20' } })
    fireEvent.change(screen.getByLabelText('Sale price incl. VAT (€) *'), { target: { value: '14.40' } })
    expect(preview('Margin')).toBe('—')                     // no cost yet
    fireEvent.change(screen.getByLabelText('Cost price excl. VAT (€)'), { target: { value: '10.20' } })
    // 18% by default: 14.40 / 1.18 = 12.20, and (12.20 − 10.20) / 12.20 = 16.4%
    expect(preview('Margin')).toBe('16.4%')
    expect(preview('Price excl. VAT')).toBe('€12.20')
    expect(preview('Stock value')).toBe('€1,020')           // 100 on hand at cost
    fireEvent.change(screen.getByLabelText('VAT rate'), { target: { value: '8' } })
    expect(preview('Margin')).toBe('23.5%')
    fireEvent.change(screen.getByLabelText('VAT rate'), { target: { value: '0' } })
    expect(preview('Margin')).toBe('29.2%')
    expect(preview('Price excl. VAT')).toBe('€14.40')
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: 14.4, cost: 10.2, vat: 0 }))
  })

  test('a cost above the net price shows a negative margin', () => {
    render(<ProductForm initial={{ name: 'Ujë', sku: 'UJE-1', price: 3.6, cost: 3.2, vat: 18, cat: 'Water' }} onSubmit={() => {}} onClose={() => {}} />)
    expect(preview('Margin')).toBe('-4.9%')                 // 3.60 / 1.18 = 3.05 < 3.20
  })
})

describe('cost, margin and stock value are for fin.view', () => {
  // The server leaves cost_price out for warehouse staff, so the product has no cost.
  const product = { id: 'p1', name: 'Birra Peja 0.5L × 20', sku: 'BIR-001', price: 14.4, vat: 18, cat: 'Beer', stock: 100, par: 50, unit: 'case', unitsPerCase: 20 }

  test('a warehouse login sees no cost field, margin or stock value, and the form sends no cost', () => {
    signIn(WAREHOUSE)
    const onSubmit = vi.fn()
    render(<ProductForm initial={product} onSubmit={onSubmit} onClose={() => {}} />)
    expect(screen.queryByLabelText('Cost price excl. VAT (€)')).toBeNull()
    expect(screen.queryByText('Margin')).toBeNull()
    expect(screen.queryByText('Stock value')).toBeNull()
    expect(screen.queryByText(/NaN/)).toBeNull()
    expect(screen.getByLabelText('Sale price incl. VAT (€) *')).toBeTruthy()   // the rest of the form is still there
    expect(preview('Price excl. VAT')).toBe('€12.20')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: 14.4, vat: 18 }))
    expect(onSubmit.mock.calls[0][0].cost).toBeUndefined()
  })

  test('the same holds on the catalog screen when a warehouse login edits a product', () => {
    signIn(WAREHOUSE)
    render(<ProductsScreen products={[product]} setProducts={() => {}} open={product} setOpen={() => {}} />)
    expect(screen.getByLabelText('Sale price incl. VAT (€) *')).toBeTruthy()
    expect(screen.queryByLabelText('Cost price excl. VAT (€)')).toBeNull()
    expect(screen.queryByText('Margin')).toBeNull()
    expect(screen.queryByText('Stock value')).toBeNull()
  })

  test('the General Manager (fin.view) still sees and sends the cost', () => {
    signIn(MANAGER)
    const onSubmit = vi.fn()
    render(<ProductForm initial={{ ...product, cost: 10.2 }} onSubmit={onSubmit} onClose={() => {}} />)
    expect((screen.getByLabelText('Cost price excl. VAT (€)') as HTMLInputElement).value).toBe('10.2')
    expect(preview('Margin')).toBe('16.4%')
    expect(preview('Stock value')).toBe('€1,020')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ cost: 10.2 }))
  })
})
