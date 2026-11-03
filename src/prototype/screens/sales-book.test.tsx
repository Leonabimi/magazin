// @vitest-environment jsdom
// sales-book.test.tsx — the VAT books dialog: a supplier invoice added to the
// purchase book (the VAT worked out from the taxable amount) and removed again;
// either refused by the server is said in words and nothing changes.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { PurchaseBook, SalesBook } from '../../api.ts'
import { registerToast } from '../runtime.ts'
import { SalesBookDialog } from './sales-book.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const sales: SalesBook = { from: '2026-10-01', to: '2026-10-31', rates: [18, 8, 0], rows: [], totals: { rates: {}, net: 0, vat: 0, total: 0, invoices: 0, creditNotes: 0 } }
const row = { id: 'pu1', date: '2026-10-12', number: 'F-77', supplier: 'Birra Peja SH.A.', supplierNui: null, supplierVat: null, rates: { 18: { net: 100, vat: 18 } }, net: 100, vat: 18, total: 118, note: null }
const buys = (rows = [row]): PurchaseBook => ({ from: '2026-10-01', to: '2026-10-31', rates: [18, 8, 0], rows, totals: { rates: {}, net: 100, vat: 18, total: 118, invoices: rows.length } })

describe('the purchase book', () => {
  test('a supplier invoice is added and removed; refusals are said and the book stays as it was', async () => {
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'salesBook').mockResolvedValue(sales)
    const book = vi.spyOn(api, 'purchaseBook').mockResolvedValue(buys())
    const add = vi.spyOn(api, 'addPurchase').mockRejectedValueOnce(new ApiError(409, 'DUPLICATE', 'F-78 from this supplier is already in the book'))
      .mockResolvedValueOnce(row as never)
    const del = vi.spyOn(api, 'deletePurchase').mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'missing permission fin.vat'))
      .mockResolvedValueOnce({} as never)
    render(<SalesBookDialog onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Purchases' }))
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Birra Peja SH.A.' } })
    fireEvent.change(screen.getByLabelText('Invoice number'), { target: { value: 'F-78' } })
    fireEvent.change(screen.getByLabelText('Taxable 18%'), { target: { value: '250,50' } })
    const addBtn = screen.getByRole('button', { name: 'Add to the purchase book' })
    fireEvent.click(addBtn)
    await waitFor(() => expect(said).toEqual(['F-78 from this supplier is already in the book']))
    expect((screen.getByLabelText('Supplier') as HTMLInputElement).value).toBe('Birra Peja SH.A.')   // kept to fix
    expect(add.mock.calls[0][0]).toMatchObject({ supplier: 'Birra Peja SH.A.', number: 'F-78', rates: { 18: { net: 250.5 } } })
    fireEvent.click(addBtn)
    await waitFor(() => expect(said.at(-1)).toBe('Purchase invoice added'))
    const loads = book.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /Remove .*F-77|Remove Birra Peja/ }))
    await waitFor(() => expect(said.at(-1)).toBe('missing permission fin.vat'))
    expect(book.mock.calls.length).toBe(loads)
    fireEvent.click(screen.getByRole('button', { name: /Remove .*F-77|Remove Birra Peja/ }))
    await waitFor(() => expect(book.mock.calls.length).toBe(loads + 1))
    expect(del).toHaveBeenCalledWith('pu1')
    off()
  })
})

describe('the books will not load', () => {
  test('the reason is shown', async () => {
    vi.spyOn(api, 'salesBook').mockRejectedValue(new Error('only fin.vat may read the books'))
    vi.spyOn(api, 'purchaseBook').mockResolvedValue(buys())
    render(<SalesBookDialog onClose={() => {}} />)
    expect(await screen.findByText(/only fin\.vat may read the books/)).toBeTruthy()
  })
})
