// @vitest-environment jsdom
// refusals.test.tsx — what the smaller dialogs say when the server refuses: a
// shop's special price (saved or removed), a count of a shop's empties, a return
// checked back by the warehouse, and stock received by scanning. Each says the
// server's reason in words and keeps what was entered.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { Product, ShopPriceRow } from '../../api.ts'
import type { ReturnRecord } from '../returns.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { ShopPricesDialog } from './shop-prices.tsx'
import { EmptiesDialog } from './empties.tsx'
import { ReturnsScreen } from './returns.tsx'
import { ReceiveStockDialog } from './scanner.tsx'

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null; off(); said.length = 0 })
const live = () => {
  mzApp.current = { live: true, reload: vi.fn(async () => {}) } as never
  off = registerToast((m: string) => { said.push(m); return 1 })
}

describe('the server refuses', () => {
  test("a shop's special price, saved or removed", async () => {
    live()
    const products = [{ id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', price: 14.4, cat: 'Beer', stock: 50 }] as Product[]
    const row: ShopPriceRow = { id: 's1', businessId: 'b1', businessName: 'Market Liria', productId: null, productName: null, listPrice: null, kind: 'pct', value: 3, endsOn: null }
    vi.spyOn(api, 'shopPrices').mockResolvedValue([row])
    vi.spyOn(api, 'saveShopPrice').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'missing permission ord.discount'))
    vi.spyOn(api, 'deleteShopPrice').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'price not found'))
    render(<ShopPricesDialog biz={{ id: 'b1', name: 'Market Liria' }} products={products} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the price for Whole catalog' }))
    await waitFor(() => expect(said).toEqual(['price not found']))
    fireEvent.change(screen.getByLabelText(/Percent off/), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }))
    await waitFor(() => expect(said).toEqual(['price not found', 'missing permission ord.discount']))
    expect((screen.getByLabelText(/Percent off/) as HTMLInputElement).value).toBe('5')
  })

  test("a count of a shop's empties", async () => {
    live()
    const bal = { business_id: 'b1', business_name: 'Bar Liria', product_id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', deposit: 3, qty: 4, value: 12 }
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [bal], total: { qty: 4, value: 12 } })
    vi.spyOn(api, 'emptiesHistory').mockResolvedValue([])
    vi.spyOn(api, 'countEmpties').mockRejectedValue(new ApiError(422, 'NEGATIVE', 'A count can not be below zero'))
    render(<EmptiesDialog biz={{ id: 'b1', name: 'Bar Liria' }} returnable={[{ id: 'p1', name: 'Birra Peja 0.5L × 20' }]} onClose={() => {}} />)
    fireEvent.change(await screen.findByPlaceholderText('4'), { target: { value: '6' } })
    fireEvent.click(screen.getByText('Save count'))
    await waitFor(() => expect(said).toEqual(['A count can not be below zero']))
    expect((screen.getByPlaceholderText('4') as HTMLInputElement).value).toBe('6')
  })

  test('a return checked back by the warehouse', async () => {
    live()
    const ret: ReturnRecord = {
      id: 'r1', order_id: 'u1', order_code: 'ORD-1', business_id: 'b1', business_name: 'Market Liria', product_id: 'p1', sku: 'BIR-001', name: 'Birra Peja',
      qty: 3, unit_price: 14.4, value: 43.2, reason: 'refused', restock: true, credit_note_id: 'c1', credit_note_code: 'CN-2026-00007',
      recorded_at: '2026-10-10 09:00:00', recorded_by_name: 'Besnik', received_qty: null, received_at: null, received_by_name: null,
    }
    vi.spyOn(api, 'returns').mockResolvedValue([ret])
    vi.spyOn(api, 'receiveReturn').mockRejectedValue(new ApiError(422, 'ALREADY_RECEIVED', 'This return was already checked'))
    render(<ReturnsScreen canCheck />)
    fireEvent.click(await screen.findByRole('button', { name: 'Back to stock' }))
    await waitFor(() => expect(said).toEqual(['This return was already checked']))
    expect(screen.getByText('3 × Birra Peja')).toBeTruthy()
  })

  test('stock received by scanning', async () => {
    live()
    const products = [{ id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', cat: 'Beer', barcode: '2010000079195', stock: 50, available: 40, reserved: 10, unitsPerCase: 20, reorderQty: 24, price: 14.4 }]
    vi.spyOn(api, 'receiveStock').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'missing permission inv.receive'))
    render(<ReceiveStockDialog products={products} onClose={() => {}} />)
    const field = screen.getByLabelText('Barcode or SKU')
    fireEvent.change(field, { target: { value: '2010000079195' } })
    fireEvent.submit(field.closest('form')!)
    fireEvent.click(screen.getByRole('button', { name: 'Add to stock' }))
    await waitFor(() => expect(said).toEqual(['missing permission inv.receive']))
    expect((screen.getByLabelText('Quantity') as HTMLInputElement).value).toBe('24')   // still there to try again
  })
})
