// @vitest-environment jsdom
// new-order-states.test.tsx — New order in the states the usual flow skips: a
// message with no products; a best guess (with the size it might be instead)
// to check; a line set back to no product; the same product added twice; a
// quantity typed as text; a shop with no city; a device with no randomUUID; the
// server's answers (below the minimum, no reason, an order without a code) and
// a change to an order whose product left the catalog; leaving mid-load.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { Business, Order, Product } from '../../api.ts'
import { NewOrderModal } from './new-order.tsx'
import { mzApp, registerToast } from '../runtime.ts'

const P = (id: string, name: string, price: number, extra: Partial<Product> = {}) =>
  ({ id, sku: id, name, price, available: 100, stock: 100, reserved: 0, cat: 'Beer', brand: '', volume: '', active: true, minOrder: 1, ...extra }) as Product
const products = [
  P('BIR-001', 'Birra Peja 0.5L × 20', 14.4, { brand: 'Birra Peja', volume: '0.5L' }),
  P('BIR-002', 'Birra Peja 0.33L × 24', 12, { brand: 'Birra Peja', volume: '0.33L', minOrder: 0 }),
  P('UJE-001', 'Ujë Rugove 0.5L × 12', 3.6, { brand: 'Rugove', volume: '0.5L' }),
]
const shops = [{ id: 'b1', name: 'Market Liria', city: '', limit: 0, balance: 0 }] as unknown as Business[]

const said: string[] = []
let off = () => {}
beforeEach(() => {
  vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania', deliveryDates: ['2099-01-02'], deliveryDays: [1, 4] })
  vi.spyOn(api, 'promotions').mockResolvedValue([])
  vi.spyOn(api, 'shopPrices').mockResolvedValue([])
  mzApp.current = { live: true, reload: vi.fn(async () => {}) } as never
  off = registerToast((m: string) => { said.push(m); return 1 })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); mzApp.current = null; off(); said.length = 0 })

const paste = (text: string) => {
  fireEvent.change(screen.getByPlaceholderText(/20 arka peja/), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Read message' }))
}
const lines = () => [...document.querySelectorAll<HTMLElement>('.nord-line')]
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create order' }))
const search = (q: string) => fireEvent.change(screen.getByPlaceholderText('Add a product: name, SKU or brand'), { target: { value: q } })

describe('New order: reading a message', () => {
  test('nothing in it is a product: said, and nothing added', () => {
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    paste('hello, how are you?')
    expect(screen.getByText('No products found in that message. Add them below instead.')).toBeTruthy()
    expect(lines()).toHaveLength(0)
  })

  test('a best guess is flagged, with the other size suggested; set back to no product it blocks the order', () => {
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Shop' }), { target: { value: 'b1' } })
    paste('5 peja')
    const [line] = lines()
    expect(line.className).toContain('check')
    expect(line.textContent).toContain('“5 peja” · check this match')
    expect(screen.getByText('1 line is a best guess — check it.')).toBeTruthy()
    const pick = within(line).getByRole('combobox', { name: 'Product' }) as HTMLSelectElement
    const suggested = [...pick.querySelectorAll('optgroup')[0].querySelectorAll('option')].map((o) => o.textContent)
    expect(suggested).toEqual(['Birra Peja 0.5L × 20', 'Birra Peja 0.33L × 24'])
    fireEvent.change(pick, { target: { value: '' } })
    expect(lines()[0].className).toContain('miss')
    expect(lines()[0].textContent).toContain('· not found')
    expect(lines()[0].querySelector('.nord-line-total')!.textContent).toBe('—')
    expect((screen.getByRole('button', { name: 'Create order' }) as HTMLButtonElement).disabled).toBe(true)
  })

  test('with the shop already chosen it stays chosen', () => {
    render(<NewOrderModal products={[...products]} businesses={[...shops, { id: 'b2', name: 'Kafe Sheshi', city: 'Pejë', limit: 0, balance: 0 } as unknown as Business]} onClose={() => {}} />)
    const shop = screen.getByRole('combobox', { name: 'Shop' }) as HTMLSelectElement
    fireEvent.change(shop, { target: { value: 'b1' } })
    paste('Kafe Sheshi: 3 rugove')
    expect(shop.value).toBe('b1')
    expect([...shop.options].map((o) => o.textContent)).toEqual(['Choose a shop…', 'Kafe Sheshi · Pejë', 'Market Liria'])
  })
})

describe('New order: lines', () => {
  test('the same product added twice is one line; a product with no minimum starts at 1; a quantity typed as text is 0', () => {
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    search('0.33'); fireEvent.click(screen.getByRole('button', { name: /Birra Peja 0\.33L/ }))
    search('0.33'); fireEvent.click(screen.getByRole('button', { name: /Birra Peja 0\.33L/ }))
    expect(lines()).toHaveLength(1)
    const qty = within(lines()[0]).getByRole('spinbutton', { name: 'Quantity' }) as HTMLInputElement
    expect(qty.value).toBe('2')
    fireEvent.change(qty, { target: { value: 'abc' } })
    expect(qty.value).toBe('0')
    expect(screen.getByText('0 lines')).toBeTruthy()
  })
})

describe('New order: sending it', () => {
  const ready = () => {
    fireEvent.change(screen.getByRole('combobox', { name: 'Shop' }), { target: { value: 'b1' } })
    paste('3 rugove')
  }

  test('no randomUUID on this device: a key is made up; an answer without a code still closes', async () => {
    vi.stubGlobal('crypto', {})
    const place = vi.spyOn(api, 'placeOrder').mockResolvedValue({} as never)
    const onPlaced = vi.fn(), onClose = vi.fn()
    render(<NewOrderModal products={products} businesses={shops} onClose={onClose} onPlaced={onPlaced} />)
    ready(); create()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(place.mock.calls[0][2]).toMatch(/^idem-\d+-[a-z0-9]+$/)
    expect(onPlaced).toHaveBeenCalledWith('')
    expect(said[0]).toMatch(/^Order {2}created for Market Liria — delivery /)
  })

  test('below the minimum; refused with no reason; the repeat refused with no reason', async () => {
    vi.spyOn(api, 'placeOrder')
      .mockRejectedValueOnce(new ApiError(422, 'BELOW_MINIMUM', 'order total 10.80 is below the minimum 50.00'))
      .mockRejectedValueOnce(new Error(''))
      .mockResolvedValueOnce({ order: { code: 'ORD-30200', delivery_date: '2099-01-02' } } as never)
    vi.spyOn(api, 'createStanding').mockRejectedValue(new Error(''))
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    ready()
    create()
    expect(await screen.findByText("This order is below the supplier's minimum.")).toBeTruthy()
    create()
    expect(await screen.findByText('Could not create the order')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mon' }))
    create()
    await waitFor(() => expect(said).toContain("The order was placed, but the repeat couldn't be saved: error"))
  })

  test("changing an order: a line whose product left the catalog is dropped; refused with no reason it says so", async () => {
    vi.spyOn(api, 'editOrder').mockRejectedValue(new Error(''))
    const order = { id: 'ORD-30157', apiId: 'a1', clientId: 'b1', client: { name: 'Market Liria' }, stage: 'pending', total: 20, notes: '', deliveryDate: null,
      lines: [{ sku: 'UJE-001', name: 'Ujë Rugove', qty: 2, price: 3.6 }, { sku: 'OLD-001', name: 'Lëng i vjetër', qty: 1, price: 4 }] } as unknown as Order
    render(<NewOrderModal products={products} businesses={shops} editing={order} onClose={() => {}} />)
    expect(lines()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Could not change the order')).toBeTruthy()
  })

  test('leaving before the delivery days, promotions or shop prices load changes nothing', async () => {
    const later: (() => void)[] = []
    vi.spyOn(api, 'workspace').mockImplementation(() => new Promise((ok) => later.push(() => ok({ name: 'x', deliveryDates: ['2099-01-09'] }))))
    vi.spyOn(api, 'promotions').mockImplementation(() => new Promise((ok) => later.push(() => ok([]))))
    vi.spyOn(api, 'shopPrices').mockImplementation(() => new Promise((ok) => later.push(() => ok([]))))
    render(<NewOrderModal products={products} businesses={shops} onClose={() => {}} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Shop' }), { target: { value: 'b1' } })
    cleanup()
    later.forEach((go) => go())
    await new Promise((r) => setTimeout(r, 10))
    expect(later).toHaveLength(3)
    expect(document.body.textContent).toBe('')
  })
})
