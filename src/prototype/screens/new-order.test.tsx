// @vitest-environment jsdom
// new-order.test.tsx — the New order / Change order screen as a person uses
// it: paste a WhatsApp message, check the lines, pick a day, create. The API
// is faked; what matters is what the screen sends.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { Business, Order, Product } from '../../api.ts'
import { NewOrderModal } from './new-order.tsx'
import { mzApp, registerToast } from '../runtime.ts'

const P = (id: string, name: string, price: number, available = 100, extra: Partial<Product> = {}) =>
  ({ id, sku: id, name, price, available, stock: available, reserved: 0, cat: 'Beer', brand: '', volume: '', active: true, minOrder: 1, ...extra }) as Product
const products = [
  P('BIR-001', 'Birra Peja 0.5L × 20', 14.4, 100, { brand: 'Birra Peja', volume: '0.5L' }),
  P('UJE-001', 'Ujë Rugove 0.5L × 12', 3.6, 100, { brand: 'Rugove', volume: '0.5L' }),
  P('ALK-001', 'Raki rrushi 0.7L', 9.5, 3, { volume: '0.7L' }),
]
const shops = [
  { id: 'b1', name: 'Market Liria', city: 'Prishtinë', limit: 6000, balance: 0 },
  { id: 'b2', name: 'Kafe Bar Sheshi', city: 'Prishtinë', limit: 100, balance: 90 },
] as Business[]

beforeEach(() => {
  vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania', deliveryDates: ['2099-01-02', '2099-01-03'], deliveryDays: [1, 4] })
  vi.spyOn(api, 'promotions').mockResolvedValue([])
  vi.spyOn(api, 'shopPrices').mockResolvedValue([])
  mzApp.current = { live: true, reload: vi.fn(async () => {}) } as never
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })

const paste = (text: string) => {
  fireEvent.change(screen.getByPlaceholderText(/20 arka peja/), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Read message' }))
}
const lineTexts = () => [...document.querySelectorAll('.nord-line')].map((l) => `${(l.querySelector('select') as HTMLSelectElement).selectedOptions[0]?.textContent}×${(l.querySelector('input') as HTMLInputElement).value}`)

describe('New order', () => {
  test('the chosen shop\'s own price is used when it is cheaper than the catalog', async () => {
    vi.spyOn(api, 'shopPrices').mockResolvedValue([
      { id: 'sp1', businessId: 'b1', businessName: 'Market Liria', productId: 'BIR-001', productName: 'Birra Peja 0.5L × 20', listPrice: 14.4, kind: 'price', value: 13, endsOn: null },
    ])
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    paste('Liria\n2 arka peja\n1 uje rugove')
    await waitFor(() => expect(document.querySelector('.nord-line-total')!.textContent).toContain('Shop price'))
    const totals = [...document.querySelectorAll('.nord-line-total')].map((e) => e.textContent)
    expect(totals[0]).toMatch(/26[.,]00/)                            // 2 × 13,00, not 2 × 14,40
    expect(totals[1]).toMatch(/3[.,]60/)
    expect(api.shopPrices).toHaveBeenCalledWith('b1')
  })
  test('a pasted message becomes lines, finds the shop, and creates the order', async () => {
    const place = vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-9', delivery_date: '2099-01-02' } })
    const onClose = vi.fn()
    render(<NewOrderModal products={products} businesses={shops} onClose={onClose} />)
    paste('Përshëndetje nga Liria!\n20 arka peja\nuje rugove x 10\nFaleminderit')
    expect(lineTexts()).toEqual(['Birra Peja 0.5L × 20×20', 'Ujë Rugove 0.5L × 12×10'])
    expect((screen.getByLabelText('Shop', { selector: 'select' }) as HTMLSelectElement).value).toBe('b1')
    await waitFor(() => expect(screen.getAllByRole('radio').length).toBe(3)) // today + the two delivery days

    fireEvent.click(screen.getByRole('button', { name: 'Create order' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const [biz, lines, idem, , opts] = place.mock.calls[0]
    expect(biz).toBe('b1')
    expect(lines).toEqual([{ productId: 'BIR-001', qty: 20 }, { productId: 'UJE-001', qty: 10 }])
    expect(idem).toBeTruthy()
    expect(opts).toEqual({ deliveryDate: '2099-01-02', channel: 'Phone' })
  })

  test('an unknown item blocks the order until it is fixed or removed', async () => {
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Shop', { selector: 'select' }), { target: { value: 'b1' } })
    paste('5 kafe turke')
    expect(screen.getByText(/1 line has no product/)).toBeTruthy()
    const create = screen.getByRole('button', { name: 'Create order' }) as HTMLButtonElement
    expect(create.disabled).toBe(true)
    fireEvent.change(document.querySelector('.nord-line select')!, { target: { value: 'ALK-001' } })
    expect(create.disabled).toBe(true) // 5 raki but only 3 in stock
    expect(screen.getByText('3 left')).toBeTruthy()
    fireEvent.change(document.querySelector('.nord-line input')!, { target: { value: '3' } })
    expect(create.disabled).toBe(false)
  })

  test('warns when the order takes the shop over its credit limit', () => {
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Shop', { selector: 'select' }), { target: { value: 'b2' } })
    paste('2 peja')
    expect(screen.getByText(/over its credit limit/)).toBeTruthy()
  })

  test('repeat days also set up a standing order', async () => {
    vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-9' } })
    const standing = vi.spyOn(api, 'createStanding').mockResolvedValue({} as never)
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Shop', { selector: 'select' }), { target: { value: 'b1' } })
    paste('2 peja')
    fireEvent.click(await screen.findByRole('button', { name: 'Thu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create order' }))
    await waitFor(() => expect(standing).toHaveBeenCalledWith({ businessId: 'b1', days: [4], lines: [{ productId: 'BIR-001', qty: 2 }], notes: undefined }))
  })
})

describe('when the server refuses', () => {
  test('the order is placed but its repeat is refused: said so, and the order still goes', async () => {
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-9', delivery_date: '2099-01-03' } })
    vi.spyOn(api, 'createStanding').mockRejectedValue(new ApiError(409, 'DUPLICATE', 'Market Liria already has a standing order on Thursdays'))
    const close = vi.fn()
    render(<NewOrderModal products={products} businesses={shops} onClose={close} />)
    fireEvent.change(screen.getByLabelText('Shop', { selector: 'select' }), { target: { value: 'b1' } })
    paste('2 peja')
    fireEvent.click(await screen.findByRole('button', { name: 'Thu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create order' }))
    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(said[0]).toBe("The order was placed, but the repeat couldn't be saved: Market Liria already has a standing order on Thursdays")
    expect(said[1]).toMatch(/^Order ORD-9 created for Market Liria/)
    off()
  })

  test('not enough stock: said in the dialog, and the retry is a new order (a new idempotency key)', async () => {
    const place = vi.spyOn(api, 'placeOrder').mockRejectedValueOnce(new ApiError(409, 'STOCK_SHORTAGE', 'short', { shortages: [] }))
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'cannot reach API'))
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Shop', { selector: 'select' }), { target: { value: 'b1' } })
    paste('2 peja')
    fireEvent.click(await screen.findByRole('button', { name: 'Create order' }))
    expect(await screen.findByText('Not enough stock for some lines — lower the quantities marked in red.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Create order' }))
    expect(await screen.findByText("Can't reach the server — try again when you're online.")).toBeTruthy()
    expect(place.mock.calls[1][2]).not.toBe(place.mock.calls[0][2])
  })
})

describe('volume discounts', () => {
  test('lines at or above a promotion minimum show the discounted price and total', async () => {
    vi.mocked(api.promotions).mockResolvedValue([{ id: 'p1', name: 'Peja 10+', productId: 'BIR-001', category: null, minQty: 10, discountPct: 10, tiers: [], startsOn: null, endsOn: null, active: true }])
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Shop', { selector: 'select' }), { target: { value: 'b1' } })
    paste('9 peja')
    await waitFor(() => expect(api.promotions).toHaveBeenCalled())
    expect(document.querySelector('.nord-foot .val')!.textContent).toBe('€129.60') // 9 × 14.40, no discount yet
    fireEvent.change(document.querySelector('.nord-line input')!, { target: { value: '11' } })
    expect(screen.getByText('10+ → −10%')).toBeTruthy()
    expect(document.querySelector('.nord-foot .val')!.textContent).toBe('€142.56') // 11 × 12.96, not 11 × 14.40 = €158.40
  })
})

describe('Change order', () => {
  const order = { id: 'ORD-5', apiId: 'u5', clientId: 'b1', client: { name: 'Market Liria' }, stage: 'pending', total: 28.8, notes: 'back door', deliveryDate: '2099-01-03',
    lines: [{ sku: 'BIR-001', name: 'Birra Peja', qty: 2, price: 14.4 }] } as unknown as Order

  test('starts from the order and saves only what the server needs', async () => {
    const edit = vi.spyOn(api, 'editOrder').mockResolvedValue({})
    render(<NewOrderModal products={products} businesses={shops} editing={order} onClose={() => {}} />)
    expect(screen.getByText('Change order ORD-5')).toBeTruthy()
    expect(screen.queryByLabelText('Shop', { selector: 'select' })).toBeNull()
    expect(lineTexts()).toEqual(['Birra Peja 0.5L × 20×2'])
    fireEvent.change(document.querySelector('.nord-line input')!, { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(edit).toHaveBeenCalledWith('u5', { lines: [{ productId: 'BIR-001', qty: 5 }], deliveryDate: '2099-01-03', notes: 'back door' }))
  })

  test("a shop's version has no message paste, no channel and no same-day option", async () => {
    render(<NewOrderModal products={products} businesses={shops} editing={order} asShop onClose={() => {}} />)
    expect(screen.queryByPlaceholderText(/20 arka peja/)).toBeNull()
    expect(screen.queryByText('Came in by')).toBeNull()
    await waitFor(() => expect(screen.getAllByRole('radio').length).toBe(2))
    expect(screen.queryByRole('radio', { name: 'Today' })).toBeNull()
  })

  test('units the order already holds count as available', () => {
    const raki = { ...order, lines: [{ sku: 'ALK-001', name: 'Raki', qty: 2, price: 9.5 }] } as unknown as Order
    render(<NewOrderModal products={products} businesses={shops} editing={raki} onClose={() => {}} />)
    fireEvent.change(document.querySelector('.nord-line input')!, { target: { value: '5' } }) // 3 free + 2 held
    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
