// @vitest-environment jsdom
// products.test.tsx — the product form: the cost is entered without VAT and
// the sale price with it, so the margin preview takes the VAT out of the price.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ProductForm } from './products.tsx'

afterEach(() => cleanup())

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
