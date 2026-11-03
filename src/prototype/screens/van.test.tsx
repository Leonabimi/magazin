// @vitest-environment jsdom
// van.test.tsx — van sales as people use them: the driver sells from the van at
// the shop's price and prints the invoice; without signal the sale is kept and
// the shop gets a delivery note; the warehouse loads a van and counts it back;
// what each says when the server refuses. Also: no signal and nothing kept, a
// refused sale to hand over, refusals with no reason, empties given back, a
// van counted with nothing missing, and searching what to load.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { Business, Order, Product, VanLoad, VanPricing } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { clearVanQueue, queuedSales } from '../van-queue.ts'
import { MyVan, VansScreen } from './van.tsx'

const printed: string[] = []
vi.mock('../invoice-print.ts', async (orig) => ({ ...(await orig<object>()), printHtml: async (html: string) => { printed.push(html) } }))

let offToast: () => void
beforeEach(() => {
  localStorage.clear(); printed.length = 0; api.token = 'tok'
  mzApp.current = { live: true, reload: vi.fn(), user: { email: 'valon@d.test', company: 'Dardania Pije' } } as never
  offToast = registerToast(() => 1)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); clearVanQueue(); mzApp.current = null; offToast() })

const line = (product_id: string, name: string, o: Partial<VanLoad['lines'][number]> = {}): VanLoad['lines'][number] => ({
  product_id, sku: product_id.toUpperCase(), name, category: 'Beer', unit: 'case', returnable: false,
  loaded: 10, sold: 0, counted: null, in_van: 10, missing: 0, list_price: 14.4, vat_rate: 18, ...o,
})
const load = (o: Partial<VanLoad> = {}): VanLoad => ({
  id: 'L1', driver_user_id: 'd1', driver_name: 'Valon Berisha', status: 'open', loaded_at: '2026-10-19 05:40:00', loaded_by_name: 'Sergi',
  back_at: null, checked_at: null, checked_by_name: null,
  lines: [line('a', 'Birra Peja'), line('b', 'Ujë Rugove', { list_price: 3.6, vat_rate: 8, returnable: true, category: 'Water' })], in_van: 20, missing: 0, ...o,
})
const pricing: VanPricing = { promotions: [], shopPrices: [{ id: 's1', businessId: 'shop1', productId: 'a', kind: 'pct', value: 10, endsOn: null }], overLimit: ['shop1'] }
const shops = [{ id: 'shop1', name: 'Market Liria', city: 'Prishtinë', tier: 'Gold', contact: 'Arta' }, { id: 'shop2', name: 'Kafe Diamond', city: 'Pejë', tier: 'Silver', contact: '' }] as unknown as Business[]

const sellTo = async (shop: string, qty: Record<string, string>) => {
  fireEvent.click(await screen.findByRole('button', { name: 'Sell' }))
  fireEvent.change(screen.getAllByLabelText('Shop').find((e) => e.tagName === 'SELECT')!, { target: { value: shop } })
  for (const [name, n] of Object.entries(qty)) fireEvent.change(screen.getByLabelText(`Quantity: ${name}`), { target: { value: n } })
}

describe('My van (driver)', () => {
  test('an empty van says so', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: null, pricing: null })
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    expect(await screen.findByText('Your van is empty')).toBeTruthy()
  })

  test('sells at the shop\'s price, warns on pay later over the credit limit, and prints the invoice', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing })
    const send = vi.spyOn(api, 'sellFromVan').mockResolvedValue({ order: { id: 'ORD-7', apiId: 'o7' } as Order, invoice: { invoice: { code: 'INV-2026-00042', status: 'open' }, lines: [], payments: [], supplier: { name: 'Dardania Pije' } } })
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    expect(await screen.findAllByText('10 in the van', { selector: 'b' })).toHaveLength(2)
    await sellTo('shop1', { 'Birra Peja': '3', 'Ujë Rugove': '2' })
    // Birra at −10% (12.96 × 3 = 38.88) + water 3.60 × 2 = 46.08
    expect(screen.getByText('Total').parentElement!.textContent).toMatch(/46[.,]08/)
    expect(screen.getByText(/is over its credit limit/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Paid in full' }))
    expect(screen.queryByText(/is over its credit limit/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Empties given back: Ujë Rugove'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sale' }))
    await screen.findByText('Order ORD-7, invoice INV-2026-00042.')
    const [body, key] = send.mock.calls[0]
    expect(body).toMatchObject({ loadId: 'L1', businessId: 'shop1', lines: [{ productId: 'a', qty: 3 }, { productId: 'b', qty: 2 }], cash: 46.08, emptiesReturned: { b: 4 } })
    expect(typeof key).toBe('string')
    fireEvent.click(screen.getByRole('button', { name: 'Print invoice' }))
    await waitFor(() => expect(printed[0]).toContain('INV-2026-00042'))
  })

  test('without signal the sale is kept on the phone and the shop gets a delivery note', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing })
    vi.spyOn(api, 'sellFromVan').mockRejectedValue(new ApiError(0, 'NETWORK'))
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    await sellTo('shop2', { 'Birra Peja': '2' })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sale' }))
    expect(await screen.findByText(/No signal: the sale is kept on this phone/)).toBeTruthy()
    expect(queuedSales()).toEqual([expect.objectContaining({ businessId: 'shop2', total: 28.8, cash: 0 })])
    fireEvent.click(screen.getByRole('button', { name: 'Print delivery note' }))
    await waitFor(() => expect(printed[0]).toContain('This is not a tax invoice.'))
    expect(printed[0]).toContain('Kafe Diamond')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    // What is left in the van counts the sale that waits; it is listed with its note.
    expect(await screen.findByText('1 sale waiting for signal')).toBeTruthy()
    expect(screen.getByText('8 in the van', { selector: 'b' })).toBeTruthy()
  })

  test('more than is in the van can\'t be confirmed', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing })
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    await sellTo('shop1', { 'Birra Peja': '11' })
    expect((screen.getByRole('button', { name: 'Confirm sale' }) as HTMLButtonElement).disabled).toBe(true)
  })

  test('back at the warehouse: the van then waits for the count and selling stops', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValueOnce({ load: load(), pricing }).mockResolvedValue({ load: load({ status: 'back', back_at: '2026-10-19 16:00:00' }), pricing })
    const back = vi.spyOn(api, 'vanBack').mockResolvedValue(load({ status: 'back' }))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Back at the warehouse' }))
    await waitFor(() => expect(back).toHaveBeenCalled())
    expect(await screen.findByText('Waiting for the count')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Sell' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('Vans (warehouse)', () => {
  const products = [{ id: 'a', sku: 'A', name: 'Birra Peja', active: true, available: 40 }, { id: 'b', sku: 'B', name: 'Ujë Rugove', active: true, available: 0 }] as unknown as Product[]

  test('loads a driver\'s van from the stock that is available', async () => {
    vi.spyOn(api, 'vanLoads').mockResolvedValue([])
    vi.spyOn(api, 'team').mockResolvedValue([{ user_id: 'd1', name: 'Valon Berisha', role_key: 'driver', status: 'active' }, { user_id: 'w1', name: 'Sergi', role_key: 'warehouse', status: 'active' }])
    const loadVan = vi.spyOn(api, 'loadVan').mockResolvedValue(load())
    render(<VansScreen products={products} canLoad canCheck embedded />)
    fireEvent.click(await screen.findByRole('button', { name: 'Load a van' }))
    await screen.findByRole('option', { name: 'Valon Berisha' })
    expect(screen.queryByRole('option', { name: 'Sergi' })).toBeNull()
    expect(screen.queryByText('Ujë Rugove')).toBeNull()               // nothing available to load
    fireEvent.change(screen.getByLabelText('Driver'), { target: { value: 'd1' } })
    fireEvent.change(screen.getByLabelText('Quantity: Birra Peja'), { target: { value: '41' } })
    expect((screen.getByRole('button', { name: 'Load the van' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Quantity: Birra Peja'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Load the van' }))
    await waitFor(() => expect(loadVan).toHaveBeenCalledWith('d1', [{ productId: 'a', qty: 12 }]))
  })

  test('counts a van back: what is short is sent as counted, the rest as all there', async () => {
    const back = load({ status: 'back', lines: [line('a', 'Birra Peja', { sold: 3, in_van: 7 }), line('b', 'Ujë Rugove', { in_van: 10 })], in_van: 17 })
    vi.spyOn(api, 'vanLoads').mockResolvedValueOnce([back]).mockResolvedValue([{ ...back, status: 'checked', missing: 2, in_van: 0, lines: back.lines.map((l) => ({ ...l, in_van: 0, missing: l.product_id === 'a' ? 2 : 0, counted: l.product_id === 'a' ? 5 : 10 })) }])
    const check = vi.spyOn(api, 'checkVan').mockResolvedValue({ ...back, status: 'checked', missing: 2 })
    render(<VansScreen products={products} canLoad={false} canCheck embedded />)
    expect(await screen.findByText('Waiting for the count')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Load a van' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Counted: Birra Peja'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save the count' }))
    await waitFor(() => expect(check).toHaveBeenCalledWith('L1', { a: 5, b: 10 }))
    expect(await screen.findByText('2 missing')).toBeTruthy()
    expect(screen.getByText('2 × Birra Peja')).toBeTruthy()
  })

  test('a manager who may only count sees no count field over what is in the van', async () => {
    vi.spyOn(api, 'vanLoads').mockResolvedValue([load()])
    render(<VansScreen products={products} canLoad={false} canCheck={false} embedded />)
    expect(await screen.findByText('On the road')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save the count' })).toBeNull()
  })
})

describe('when the server refuses', () => {
  let said: string[]
  let off: () => void
  beforeEach(() => { said = []; off = registerToast((m: string) => { said.push(m); return 1 }) })
  afterEach(() => off())
  const sale = { id: 'ORD-7', apiId: 'o7', vanLoadId: 'L1', client: { name: 'Market Liria' }, total: 43.2 } as unknown as Order

  test('the driver: a sold invoice printed again, or not; back at the warehouse refused', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing })
    vi.spyOn(api, 'vanSaleInvoice').mockResolvedValueOnce({ invoice: { code: 'INV-2026-00042', status: 'open' }, lines: [], payments: [], supplier: { name: 'Dardania Pije' } })
      .mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'invoice not found'))
    vi.spyOn(api, 'vanBack').mockRejectedValue(new ApiError(422, 'WRONG_STATE', 'This van was already counted'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MyVan businesses={shops} orders={[sale]} driverName="Valon Berisha" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Invoice' }))
    await waitFor(() => expect(printed[0]).toContain('INV-2026-00042'))
    fireEvent.click(screen.getByRole('button', { name: 'Invoice' }))
    await waitFor(() => expect(said).toEqual(['invoice not found']))
    fireEvent.click(screen.getByRole('button', { name: /Back at the warehouse/ }))
    await waitFor(() => expect(said).toEqual(['invoice not found', 'This van was already counted']))
  })

  test('a sale the van can no longer cover; any other refusal in words', async () => {
    const myVan = vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing })
    vi.spyOn(api, 'sellFromVan').mockRejectedValueOnce(new ApiError(409, 'VAN_SHORTAGE', 'short'))
      .mockRejectedValueOnce(new ApiError(403, 'READ_ONLY', 'The workspace is read-only'))
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    await sellTo('shop2', { 'Birra Peja': '2' })
    const calls = myVan.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sale' }))
    await waitFor(() => expect(said).toEqual(["There isn't that much in the van any more."]))
    expect(myVan.mock.calls.length).toBeGreaterThan(calls)          // what is in the van, again
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sale' }))
    await waitFor(() => expect(said.at(-1)).toBe('The workspace is read-only'))
  })

  const products = [{ id: 'a', sku: 'A', name: 'Birra Peja', active: true, available: 40 }] as unknown as Product[]
  test('the warehouse: a count refused; a van loaded again before it was counted', async () => {
    vi.spyOn(api, 'vanLoads').mockResolvedValue([load({ status: 'back' })])
    vi.spyOn(api, 'checkVan').mockRejectedValue(new ApiError(422, 'WRONG_STATE', 'Already counted'))
    vi.spyOn(api, 'team').mockResolvedValue([{ user_id: 'd1', name: 'Valon Berisha', role_key: 'driver', status: 'active' }])
    vi.spyOn(api, 'loadVan').mockRejectedValueOnce(new ApiError(422, 'VAN_NOT_COUNTED', 'x')).mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'internal server error'))
    render(<VansScreen products={products} canLoad canCheck embedded />)
    fireEvent.click(await screen.findByRole('button', { name: 'Save the count' }))
    await waitFor(() => expect(said).toEqual(['Already counted']))
    fireEvent.click(screen.getByRole('button', { name: 'Load a van' }))
    await screen.findByRole('option', { name: 'Valon Berisha' })
    fireEvent.change(screen.getByLabelText('Driver'), { target: { value: 'd1' } })
    fireEvent.change(screen.getByLabelText('Quantity: Birra Peja'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Load the van' }))
    await waitFor(() => expect(said.at(-1)).toBe('Count what came back on this van before loading it again.'))
    fireEvent.click(screen.getByRole('button', { name: 'Load the van' }))
    await waitFor(() => expect(said.at(-1)).toBe('internal server error'))
  })
})

describe('vans: the rest of their states', () => {
  let said: string[]
  let off: () => void
  beforeEach(() => { said = []; off = registerToast((m: string) => { said.push(m); return 1 }) })
  afterEach(() => off())

  test('no signal and nothing kept on this phone: the van is empty, with the no-signal note', async () => {
    vi.spyOn(api, 'myVan').mockRejectedValue(new ApiError(0, 'NETWORK', 'cannot reach API'))
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    expect(await screen.findByText('Your van is empty')).toBeTruthy()
    expect(screen.getByText(/No signal: this is your van as last loaded/)).toBeTruthy()
  })

  test('a sale the server refused: what to hand over, its delivery note, Done', async () => {
    localStorage.setItem('mz_van_unsent', JSON.stringify([{
      key: 'k1abcdef-0000', at: '2026-10-19T08:00:00.000Z', loadId: 'L1', businessId: 'shop1', shopName: 'Market Liria',
      lines: [{ productId: 'a', qty: 2 }], priced: [], total: 28.8, cash: 20, error: { status: 422, code: 'VAN_CLOSED' }, refusedAt: '2026-10-19T09:00:00.000Z',
    }]))
    mzApp.current = { live: true, reload: vi.fn(), user: { email: 'valon@d.test' } } as never   // no company name
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing })
    render(<MyVan businesses={shops} orders={[]} driverName="Valon Berisha" />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Not sent: Market Liria · €28.80')
    expect(alert.textContent).toContain('The van was already counted at the warehouse. · Hand the €20.00 you took to Finance.')
    fireEvent.click(screen.getByRole('button', { name: 'Delivery note' }))
    await waitFor(() => expect(printed).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('back at the warehouse called off; refusals with no reason', async () => {
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing: null })
    const back = vi.spyOn(api, 'vanBack').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'vanSaleInvoice').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'sellFromVan').mockRejectedValue(new ApiError(403, 'READ_ONLY', ''))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    const sale = { id: 'ORD-7', apiId: 'o7', vanLoadId: 'L1', client: { name: 'Market Liria' }, total: 43.2 } as unknown as Order
    render(<MyVan businesses={shops} orders={[sale]} driverName="Valon Berisha" />)
    fireEvent.click(await screen.findByRole('button', { name: /Back at the warehouse/ }))
    expect(back).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Back at the warehouse/ }))
    await waitFor(() => expect(said).toEqual(['Could not save']))
    fireEvent.click(screen.getByRole('button', { name: 'Invoice' }))
    await waitFor(() => expect(said).toEqual(['Could not save', 'Could not load the invoice']))
    expect(confirm).toHaveBeenCalledTimes(2)
  })

  test('a sale: shops searched, one with no city; empties given back; no shop prices known; no randomUUID; a refusal with no reason', async () => {
    vi.stubGlobal('crypto', {})
    vi.spyOn(api, 'myVan').mockResolvedValue({ load: load(), pricing: null })
    const send = vi.spyOn(api, 'sellFromVan').mockRejectedValueOnce(new ApiError(403, 'READ_ONLY', '')).mockResolvedValue({ order: { id: 'ORD-8', apiId: 'o8' } as Order, invoice: { invoice: { code: 'INV-2026-00043' } } } as never)
    const all = [...shops, { id: 'shop3', name: 'Bar Ari', city: '', contact: '' }] as unknown as Business[]
    render(<MyVan businesses={all} orders={[]} driverName="Valon Berisha" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sell' }))
    fireEvent.change(screen.getByPlaceholderText('Search shops'), { target: { value: 'ari' } })
    const shop = screen.getAllByLabelText('Shop').find((e) => e.tagName === 'SELECT') as HTMLSelectElement
    expect([...shop.options].map((o) => o.textContent)).toEqual(['Choose a shop', 'Bar Ari'])
    fireEvent.change(shop, { target: { value: 'shop3' } })
    fireEvent.change(screen.getByLabelText('Quantity: Ujë Rugove'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Empties given back: Ujë Rugove'), { target: { value: '3' } })
    expect(screen.queryByText(/is over its credit limit/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sale' }))
    await waitFor(() => expect(said).toEqual(['READ_ONLY']))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm sale' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(send.mock.calls[1][0]).toMatchObject({ businessId: 'shop3', emptiesReturned: { b: 3 } })
    expect(send.mock.calls[1][1]).toMatch(/^van-\d+-/)
    vi.unstubAllGlobals()
  })

  test('the warehouse: a van counted with nothing missing, by whom; one waiting; searching what to load; refusals with no reason', async () => {
    const counted = load({ id: 'L0', status: 'checked', missing: 0, checked_by_name: 'Sergi', lines: [line('a', 'Birra Peja', { counted: 10, in_van: 0 })] })
    vi.spyOn(api, 'vanLoads').mockResolvedValue([load({ status: 'back', back_at: '2026-10-19 15:00:00' }), counted])
    vi.spyOn(api, 'checkVan').mockRejectedValueOnce(new Error('')).mockResolvedValueOnce({ missing: 0 } as never)
    vi.spyOn(api, 'team').mockRejectedValue(new Error('offline'))
    render(<VansScreen products={[{ id: 'a', sku: 'A', name: 'Birra Peja', active: true, available: 40 }, { id: 'u', sku: 'U', name: 'Ujë Rugove', active: true, available: 9 }] as unknown as Product[]} canLoad canCheck />)
    expect(await screen.findByText('Counted')).toBeTruthy()
    expect(screen.getByText(/· back 10 · Sergi$/)).toBeTruthy()
    expect(screen.getByText(/back at /)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save the count' }))
    await waitFor(() => expect(said).toEqual(['Could not save']))
    fireEvent.click(screen.getByRole('button', { name: 'Save the count' }))
    await waitFor(() => expect(said.at(-1)).toBe('Van counted: everything is back in stock'))
    fireEvent.click(screen.getByRole('button', { name: 'Load a van' }))
    fireEvent.change(screen.getByLabelText('Quantity: Ujë Rugove'), { target: { value: '4' } })
    fireEvent.change(screen.getByPlaceholderText('Search products'), { target: { value: 'peja' } })
    expect(screen.getByLabelText('Quantity: Ujë Rugove')).toBeTruthy()       // typed in: kept in view
    fireEvent.change(screen.getByLabelText('Quantity: Ujë Rugove'), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText('Search products'), { target: { value: 'nothing like it' } })
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy()
    expect(await screen.findByRole('option', { name: 'Choose a driver' })).toBeTruthy()   // the team would not load: no drivers
  })
})
