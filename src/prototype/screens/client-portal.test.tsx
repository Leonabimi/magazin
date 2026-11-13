// @vitest-environment jsdom
// client-portal.test.tsx — the shop's portal as a shop uses it: a cart that can hold all
// the stock that is available (not half of it), checkouts that fail (nothing orderable,
// no connection, the repeat refused), ordering in the offline sample, cancelled orders
// that say so in My orders, on the phone cards and on the Account page; invoices on a
// phone; Change password from the menu. A saved cart holding a product the supplier
// has since removed; double taps, leaving mid-load, and refusals with no reason.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { ClientPortal } from './client-portal.tsx'

const printInvoice = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../invoice-print.ts', async (orig) => ({ ...(await orig<object>()), printInvoice }))

const biz = { id: 'b1', code: 'C-001', name: 'Market Liria', city: 'Prishtinë', color: '#A8552B', balance: 0, email: 'liria@shop.test', contact: 'Besnik' }
const user = { name: 'Besnik', email: 'liria@shop.test', company: 'Dardania Pije', type: 'client', live: true, biz }
const icetea = { id: 'p-ice', sku: 'PIJ-003', name: 'Ice tea pjeshkë 0.5L × 12', cat: 'Soft drinks', price: 9.6, vat: 18, stock: 12, reserved: 0, par: 30, minOrder: 1, unitsPerCase: 12, active: true }
const wine = { id: 'p-wine', sku: 'VER-002', name: 'Verë e bardhë 0.75L × 6', cat: 'Wine', price: 22.8, vat: 18, stock: 160, reserved: 2, par: 20, minOrder: 1, unitsPerCase: 6, active: true }

const line = (p: typeof icetea, qty: number) => ({ sku: p.sku, name: p.name, qty, price: p.price, vat: 18 })
let seq = 30100
const order = (stage: string, total: number, extra: Record<string, unknown> = {}) => ({
  id: `ORD-${++seq}`, apiId: `api-${seq}`, clientId: 'b1', client: biz, total, items: 2, placed: '12 Aug', placedAt: '2026-08-12T09:00:00Z',
  channel: 'Portal', priority: 'Normal', stage, driver: null, notes: '', deliveryDate: null, lines: [line(icetea, 2)], ...extra,
})

function open(opts: { cart?: { sku: string; qty: number }[]; products?: unknown[]; orders?: unknown[] } = {}) {
  if (opts.cart) localStorage.setItem('mz_cart_b1', JSON.stringify({ lines: opts.cart, note: '' }))
  render(<ClientPortal user={user} businesses={[biz]} setBusinesses={() => {}} products={opts.products ?? [icetea, wine]} setProducts={() => {}} orders={opts.orders ?? []} setOrders={() => {}} onSignOut={() => {}} />)
}
const nav = (label: RegExp | string) => fireEvent.click(screen.getAllByRole('button', { name: label }).find(b => b.classList.contains('port-nav-item'))!)
// The cart opener is a real button (keyboard, screen readers).
const openCart = () => fireEvent.click(document.querySelector<HTMLButtonElement>('button.port-cart-mini')!)
const toast = () => document.querySelector('.cp-toast')?.textContent ?? ''

beforeEach(() => {
  seq = 30100
  localStorage.clear()
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user } as never
  vi.spyOn(api, 'promotions').mockResolvedValue([])
  vi.spyOn(api, 'shopPrices').mockResolvedValue([])
  vi.spyOn(api, 'workspace').mockResolvedValue({ deliveryDates: [], minOrder: 0, orderCutoff: '', deliveryDays: [] } as never)
  vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
  vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 0, movements: [] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null; localStorage.clear() })

describe('placing an order', () => {
  test('10 of 12 in stock is a valid order: the cart counts its own quantity once', async () => {
    const place = vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-31000' } } as never)
    open({ cart: [{ sku: 'PIJ-003', qty: 10 }] })
    openCart()
    await waitFor(() => expect(api.workspace).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(place).toHaveBeenCalled())
    expect(place.mock.calls[0][1]).toEqual([{ productId: 'p-ice', qty: 10 }])
    expect(toast()).not.toMatch(/left of/)
  })

  test('all 12 can be ordered, but 13 cannot: "Only 12 left", not "Only 0"', async () => {
    const place = vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-31001' } } as never)
    open({ cart: [{ sku: 'PIJ-003', qty: 13 }] })
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe('Only 12 left of Ice tea pjeshkë 0.5L × 12'))
    expect(place).not.toHaveBeenCalled()
  })

  test('what other orders have reserved is not available: 160 on hand and 2 reserved leaves 158', async () => {
    const place = vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-31002' } } as never)
    open({ cart: [{ sku: 'VER-002', qty: 159 }] })
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe('Only 158 left of Verë e bardhë 0.75L × 6'))
    expect(place).not.toHaveBeenCalled()
    cleanup()
    open({ cart: [{ sku: 'VER-002', qty: 158 }] })
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(place).toHaveBeenCalled())
  })

  test('the catalog adds one at a time up to what is available, then says so', async () => {
    open({ products: [{ ...icetea, stock: 5, reserved: 2 }] })        // 3 available
    nav(/^Catalog/)
    const card = await screen.findByText('Ice tea pjeshkë 0.5L × 12')
    expect(card).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }))        // 1
    const plus = () => within(document.querySelector('.cat-stepper') as HTMLElement).getByRole('button', { name: '+' })
    fireEvent.click(plus())                                                      // 2
    fireEvent.click(plus())                                                      // 3
    expect(document.querySelector('.cat-stepper .mono')!.textContent).toBe('3')
    fireEvent.click(plus())                                                      // refused
    await waitFor(() => expect(toast()).toBe('Ice tea pjeshkë 0.5L × 12 is out of stock'))
    expect(document.querySelector('.cat-stepper .mono')!.textContent).toBe('3')
  })
})

describe('cancelled orders', () => {
  const orders = () => [order('pending', 20), order('cancelled', 31.5), order('delivered', 48)]

  test('My orders names the stage on the table row and the phone card: Cancelled, not an empty pill', () => {
    open({ orders: orders() })
    nav(/^My orders/)
    const row = document.querySelector<HTMLElement>('tr.emp-row:nth-child(2)')!      // newest first: delivered, cancelled, pending
    const rows = [...document.querySelectorAll<HTMLElement>('tr.emp-row')]
    const cancelledRow = rows.find(r => r.textContent!.includes('ORD-30102'))!
    expect(row).toBeTruthy()
    const pill = cancelledRow.querySelector('.pill')!
    expect(pill.textContent).toBe('Cancelled')
    expect(pill.classList.contains('danger')).toBe(true)
    expect(pill.classList.contains('accent')).toBe(false)
    // every row has a stage with words in it
    for (const r of rows) expect(r.querySelector('.pill')!.textContent!.length).toBeGreaterThan(0)
  })

  test('the phone card says Cancelled, never "Waiting for your supplier to approve"', () => {
    open({ orders: orders() })
    nav(/^My orders/)
    const cards = [...document.querySelectorAll<HTMLElement>('.ocard')]
    const cancelled = cards.find(c => c.textContent!.includes('ORD-30102'))!
    expect(cancelled.querySelector('.ocard-meta')!.textContent).toBe('CancelledCancelled')   // the line, then the pill
    expect(cancelled.textContent).not.toMatch(/Waiting for your supplier/)
    expect(cards.find(c => c.textContent!.includes('ORD-30101'))!.textContent).toMatch(/Waiting for your supplier to approve/)
  })

  test('a cancelled order is not "active" in the header', () => {
    open({ orders: orders() })
    nav(/^My orders/)
    expect(document.querySelector('.port-hd .sub')!.textContent).toBe('3 orders · 1 active')
  })

  test('Account: orders, total spent and average basket leave the cancelled order out', () => {
    open({ orders: orders() })
    nav(/^Account/)
    const value = (label: string) => [...document.querySelectorAll('.od-kv .lbl')].find(e => e.textContent === label)!.nextElementSibling!.textContent
    expect(value('Orders')).toBe('2')
    expect(value('Total spent')).toBe('€68')       // 20 + 48, not 99.5
    expect(value('Avg basket')).toBe('€34')
  })
})

test('the portal opens on the dashboard without errors', async () => {
  open({ orders: [order('delivered', 48)] })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  expect(screen.getByText(/Hello, Market Liria/)).toBeTruthy()
})

describe('checkouts that do not go through', () => {
  test('nothing in the cart can be ordered (not in the catalog any more)', async () => {
    const place = vi.spyOn(api, 'placeOrder')
    open({ cart: [{ sku: 'PIJ-003', qty: 1 }], products: [{ ...icetea, id: undefined }] })
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe("These items aren't available to order right now."))
    expect(place).not.toHaveBeenCalled()
  })

  test('no connection, or another refusal: said in words, the cart kept', async () => {
    vi.spyOn(api, 'placeOrder').mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'cannot reach API'))
      .mockRejectedValueOnce(new ApiError(403, 'READ_ONLY', 'The workspace is read-only'))
    open({ cart: [{ sku: 'VER-002', qty: 1 }] })
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe("Can't reach the server — try again when you're online."))
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe('The workspace is read-only'))
    expect(document.querySelector('.cp-cart-pnl')).toBeTruthy()
  })

  test('the order is placed but its repeat is refused: the shop is told the order stands', async () => {
    vi.mocked(api.workspace).mockResolvedValue({ deliveryDates: ['2026-11-04'], minOrder: 0, orderCutoff: '', deliveryDays: [3] } as never)
    vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-31010' } } as never)
    vi.spyOn(api, 'createStanding').mockRejectedValue(new Error('A standing order already exists for these days'))
    const said: string[] = []
    registerToast((m: string) => { said.push(m) })
    open({ cart: [{ sku: 'VER-002', qty: 2 }] })
    openCart()
    fireEvent.click(await screen.findByRole('button', { name: 'Wed' }))
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(said).toEqual(["The order was placed, but the repeat couldn't be saved: A standing order already exists for these days"]))
    await waitFor(() => expect(toast()).toBe('Order ORD-31010 placed — stock reserved'))
  })
})

describe('the offline sample (no server)', () => {
  test('an order is kept on the device and its stock reserved', async () => {
    mzApp.current = null
    const setOrders = vi.fn(), setProducts = vi.fn()
    localStorage.setItem('mz_cart_b1', JSON.stringify({ lines: [{ sku: 'VER-002', qty: 3 }], note: 'Pas orës 10' }))
    render(<ClientPortal user={{ ...user, live: false }} businesses={[biz]} setBusinesses={() => {}} products={[icetea, wine]} setProducts={setProducts} orders={[]} setOrders={setOrders} onSignOut={() => {}} />)
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe('Order ORD-30201 placed — stock reserved'))
    const [added] = setOrders.mock.calls[0][0]([])
    expect(added).toMatchObject({ id: 'ORD-30201', clientId: 'b1', total: 68.4, items: 3, stage: 'pending', channel: 'Portal', notes: 'Pas orës 10' })
    expect(setProducts.mock.calls[0][0]([icetea, wine]).map((p: { reserved: number }) => p.reserved)).toEqual([0, 5])
  })
})

describe('the rest of the portal', () => {
  test('on a phone, an invoice card prints its PDF (the card or its button)', async () => {
    vi.spyOn(api, 'invoices').mockResolvedValue([{ id: 'i1', code: 'INV-2026-00041', order_code: 'ORD-30157', due_date: '2026-11-30', total: 57.6, balance: 57.6, status: 'open' }] as never)
    open()
    nav(/Invoices/)
    const card = (await screen.findAllByText('INV-2026-00041')).map(e => e.closest('.ocard')).find(Boolean) as HTMLElement
    fireEvent.click(card)
    fireEvent.keyDown(card, { key: 'Enter' })
    fireEvent.click(within(card).getByRole('button', { name: /Print \/ PDF/ }))
    await waitFor(() => expect(printInvoice).toHaveBeenCalledTimes(3))
    expect(printInvoice).toHaveBeenCalledWith('i1', 'Dardania Pije')
  })

  test('Change password from the menu', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(document.querySelector('.modal')!.textContent).toContain('Change password')
  })
})

describe('the portal in less usual states', () => {
  test('My orders: each stage in words, with and without its times and driver; High priority and the delivery day', () => {
    open({ orders: [
      order('delivery', 20, { driver: 'Valon', pickedAt: '2026-08-12T10:00:00Z', priority: 'High', deliveryDate: '2026-08-13' }),
      order('delivery', 20, { driver: null, pickedAt: null }),
      order('picking', 20, { invoicedAt: '2026-08-12T09:30:00Z' }), order('picking', 20, { invoicedAt: null }),
      order('approved', 20, { approvedAt: '2026-08-12T09:10:00Z' }), order('approved', 20, { approvedAt: null }),
    ] })
    nav(/My orders/)
    const text = document.querySelector('main')!.textContent!
    for (const s of ['On the way with Valon · left the warehouse', 'Invoiced 12 Aug · being picked', 'Invoiced · being picked', 'Approved 12 Aug', 'Approved · invoicing next', 'Late · due']) expect(text).toContain(s)
    // Live tracking marks a High-priority delivery.
    nav(/Live tracking/)
    expect(document.querySelector('main')!.textContent).toContain('High')
  })

  test('Invoices: none yet; then paid, overdue, part-paid and open (one with no order); a list that will not load; a print that fails', async () => {
    const list = vi.spyOn(api, 'invoices').mockResolvedValueOnce([])
    open()
    nav(/Invoices/)
    expect(await screen.findByText('No invoices yet')).toBeTruthy()
    cleanup()
    const inv = (o: Record<string, unknown>) => ({ id: 'i1', code: 'INV-2026-00041', order_code: 'ORD-30101', due_date: '2026-11-30', total: 50, amount_paid: 0, balance: 50, status: 'open', overdue: false, ...o })
    list.mockResolvedValueOnce([inv({ status: 'paid', balance: 0 }), inv({ id: 'i2', code: 'INV-2026-00042', overdue: true }), inv({ id: 'i3', code: 'INV-2026-00043', amount_paid: 20, balance: 30 }), inv({ id: 'i4', code: 'INV-2026-00044', order_code: null }), inv({ id: 'i5', status: 'void' })] as never)
    printInvoice.mockRejectedValueOnce(new Error('The printer is offline'))
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    open()
    nav(/Invoices/)
    await screen.findAllByText('INV-2026-00042')
    const pills = [...document.querySelectorAll('table .pill')].map((p) => p.textContent)
    expect(pills).toEqual(expect.arrayContaining(['Paid', 'Overdue', 'Part paid', 'Open']))
    expect(document.querySelector('main')!.textContent).toContain('1 overdue')
    fireEvent.click(screen.getAllByRole('button', { name: /Print \/ PDF/ })[0])
    await waitFor(() => expect(said).toEqual(['The printer is offline']))
    off()
    cleanup()
    list.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'internal server error'))
    open()
    nav(/Invoices/)
    expect(await screen.findByText("Couldn't load invoices")).toBeTruthy()
  })

  test('Account with little filled in: no limit, contact or email, no orders yet; the statement opens', async () => {
    vi.spyOn(api, 'statement').mockReturnValue(new Promise(() => {}) as never)
    const bare = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', tier: 'Gold', color: '#A8552B' }
    render(<ClientPortal user={{ ...user, biz: undefined }} businesses={[bare]} setBusinesses={() => {}} products={[icetea]} setProducts={() => {}} orders={[]} setOrders={() => {}} onSignOut={() => {}} />)
    nav(/Account/)
    const text = document.querySelector('main')!.textContent!
    expect(text).toContain('Market Liria')
    expect(text).toContain('—')
    fireEvent.click(screen.getByRole('button', { name: /Account statement/ }))
    expect(document.querySelector('.modal')).toBeTruthy()
  })

  test('the catalog: an item out of stock says so; stepping a line down to nothing takes it out', async () => {
    const out = { ...icetea, id: 'p-out', sku: 'OUT-1', name: 'Lëng mbaruar', stock: 0, reserved: 0 }
    open({ products: [out, wine], cart: [{ sku: 'VER-002', qty: 1 }] })
    nav(/Catalog/)
    const outCard = [...document.querySelectorAll<HTMLElement>('.cat-card')].find((c) => c.textContent!.includes('Lëng mbaruar'))!
    const add = outCard.querySelector<HTMLButtonElement>('.cat-card-add')
    if (add && !add.disabled) { fireEvent.click(add); await waitFor(() => expect(toast()).toBe('Lëng mbaruar is out of stock')) }
    const wineCard = [...document.querySelectorAll<HTMLElement>('.cat-card')].find((c) => c.textContent!.includes('Verë'))!
    fireEvent.click([...wineCard.querySelectorAll<HTMLButtonElement>('.cat-stepper button')].find((b) => b.textContent!.includes('−') || b.textContent!.includes('-'))!)
    await waitFor(() => expect(JSON.parse(localStorage.getItem('mz_cart_b1') || '{"lines":[]}').lines).toEqual([]))
  })

  test('checkout answers: a delivery day gone meanwhile; an order placed without a code or day; an error with no message', async () => {
    vi.spyOn(api, 'placeOrder')
      .mockRejectedValueOnce(new ApiError(422, 'DELIVERY_DATE', 'x'))
      .mockRejectedValueOnce(Object.assign(new ApiError(500, 'INTERNAL', ''), { message: '' }))
      .mockResolvedValueOnce({ order: {} } as never)
    const uuid = globalThis.crypto.randomUUID
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
    try {
      open({ cart: [{ sku: 'VER-002', qty: 1 }] })
      openCart()
      const place = () => fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
      place()
      await waitFor(() => expect(toast()).toBe('That delivery day is no longer available — pick another.'))
      place()
      await waitFor(() => expect(toast()).toBe('Could not place the order'))
      place()
      await waitFor(() => expect(toast()).toBe('Order  placed — stock reserved'))
    } finally {
      Object.defineProperty(globalThis.crypto, 'randomUUID', { value: uuid, configurable: true })
    }
  })
})

describe('a saved cart holding a product the supplier has since removed', () => {
  test('it is named as gone, checkout says to remove it and sends nothing; Remove takes it out and the order goes', async () => {
    const place = vi.spyOn(api, 'placeOrder').mockResolvedValue({ order: { code: 'ORD-31020' } } as never)
    open({ cart: [{ sku: 'GONE-1', qty: 2 }, { sku: 'VER-002', qty: 1 }] })
    openCart()
    const gone = [...document.querySelectorAll<HTMLElement>('.cp-cart-row')].find((r) => r.textContent!.includes('GONE-1'))!
    expect(gone.textContent).toContain('No longer in the catalog')
    expect(gone.textContent).not.toContain('undefined')
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe('GONE-1 is no longer in the catalog — remove it from your cart.'))
    expect(place).not.toHaveBeenCalled()
    fireEvent.click(within(gone).getByRole('button', { name: 'Remove' }))
    expect(document.querySelectorAll('.cp-cart-row')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(place).toHaveBeenCalledTimes(1))
    expect(place.mock.calls[0][1]).toEqual([{ productId: 'p-wine', qty: 1 }])
  })
})

describe('the portal: what is left', () => {
  test('a cart closed before the schedule loads; a schedule with nothing set; below the minimum shows the new schedule', async () => {
    let answer!: (w: unknown) => void
    vi.mocked(api.workspace).mockImplementationOnce(() => new Promise((r) => { answer = r }) as never).mockResolvedValue({} as never)
    vi.spyOn(api, 'placeOrder').mockRejectedValue(new ApiError(422, 'BELOW_MINIMUM', 'x'))
    open({ cart: [{ sku: 'VER-002', qty: 1 }] })
    openCart()
    fireEvent.click(document.querySelector('.cp-cart-pnl .iconbtn')!)
    answer({ deliveryDates: ['2099-01-02'] })
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe("This order is below the supplier's minimum."))
    await waitFor(() => expect(vi.mocked(api.workspace).mock.calls.length).toBe(3))
  })

  test('a double tap on Place order sends one order; a repeat refused with no reason says "error"', async () => {
    vi.mocked(api.workspace).mockResolvedValue({ deliveryDates: ['2099-01-07'], minOrder: 0, orderCutoff: '16:00', deliveryDays: [3] } as never)
    let done!: (v: unknown) => void
    const place = vi.spyOn(api, 'placeOrder').mockImplementation(() => new Promise((r) => { done = r }) as never)
    vi.spyOn(api, 'createStanding').mockRejectedValue(new Error(''))
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    open({ cart: [{ sku: 'VER-002', qty: 1 }] })
    openCart()
    fireEvent.click(await screen.findByRole('button', { name: 'Wed' }))
    const btn = screen.getByRole('button', { name: /Place order/ })
    fireEvent.click(btn); fireEvent.click(btn)
    await act(async () => { done({ order: { code: 'ORD-31030', delivery_date: '2099-01-07' } }) })
    await waitFor(() => expect(said).toEqual(["The order was placed, but the repeat couldn't be saved: error"]))
    expect(place).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(toast()).toMatch(/^Order ORD-31030 placed — delivery /))
    off()
  })

  test('the offline sample: a product with no reserved count gets this order\'s; an order opened has no Change', async () => {
    mzApp.current = null
    const setProducts = vi.fn()
    localStorage.setItem('mz_cart_b1', JSON.stringify({ lines: [{ sku: 'VER-002', qty: 3 }], note: '' }))
    const o = order('pending', 20)
    render(<ClientPortal user={{ ...user, live: false }} businesses={[biz]} setBusinesses={() => {}} products={[icetea, { ...wine, reserved: undefined }]} setProducts={setProducts} orders={[o]} setOrders={() => {}} onSignOut={() => {}} />)
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(setProducts).toHaveBeenCalled())
    expect(setProducts.mock.calls[0][0]([icetea, { ...wine, reserved: undefined }])[1].reserved).toBe(3)
    nav(/My orders/)
    const card = document.querySelector<HTMLElement>('.ocards .ocard')!
    fireEvent.keyDown(card, { key: 'Tab' })
    expect(document.querySelector('.od-drawer')).toBeNull()
    fireEvent.keyDown(card, { key: 'Enter' })
    expect(document.querySelector('.od-drawer')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Change order/ })).toBeNull()
  })

  test('Invoices with no supplier name, a balance not given, a print that fails with no reason; leaving before they load', async () => {
    let answer!: (r: unknown) => void
    const list = vi.spyOn(api, 'invoices').mockImplementationOnce(() => new Promise((r) => { answer = r }) as never)
    open()
    nav(/Invoices/)
    cleanup()
    answer([])
    list.mockRejectedValueOnce(new Error(''))
    open()
    nav(/Invoices/)
    expect(await screen.findByText('Could not load invoices')).toBeTruthy()
    cleanup()
    list.mockResolvedValueOnce([{ id: 'i1', code: 'INV-2026-00041', order_code: 'ORD-1', due_date: '2026-11-30', total: 50, status: 'open' }] as never)
    printInvoice.mockRejectedValueOnce(new Error(''))
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    render(<ClientPortal user={{ ...user, company: '' }} businesses={[biz]} setBusinesses={() => {}} products={[icetea]} setProducts={() => {}} orders={[]} setOrders={() => {}} onSignOut={() => {}} />)
    nav(/Invoices/)
    expect(await screen.findByText(/€0\.00 outstanding/)).toBeTruthy()
    const card = (await screen.findAllByText('INV-2026-00041')).map((e) => e.closest('.ocard')).find(Boolean) as HTMLElement
    fireEvent.keyDown(card, { key: 'Tab' })
    expect(printInvoice).not.toHaveBeenCalled()
    fireEvent.click(card)
    await waitFor(() => expect(said).toEqual(['Could not print the invoice']))
    expect(printInvoice).toHaveBeenCalledWith('i1', 'Your supplier')
    off()
  })

  test('the menu opens the side navigation on a phone', () => {
    open()
    const menu = screen.getAllByRole('button').find((b) => /menu/i.test(b.getAttribute('aria-label') || ''))!
    fireEvent.click(menu)
    expect(document.querySelector('.port-shell')!.getAttribute('data-nav')).toBe('open')
  })
})

describe('messages one after another', () => {
  test('"Added to cart" just before a refused checkout does not hide the refusal when its own time is up', async () => {
    vi.spyOn(api, 'placeOrder').mockRejectedValue(new ApiError(409, 'STOCK_SHORTAGE', 'one or more lines exceed available stock'))
    open({ cart: [{ sku: 'VER-002', qty: 1 }] })
    nav(/Catalog/)
    const wineCard = [...document.querySelectorAll<HTMLElement>('.cat-card')].find((c) => c.textContent!.includes('Verë'))!
    fireEvent.click([...wineCard.querySelectorAll<HTMLButtonElement>('.cat-stepper button')].find((b) => b.textContent!.includes('+'))!)
    expect(toast()).toBe('Added to cart')
    openCart()
    fireEvent.click(screen.getByRole('button', { name: /Place order/ }))
    await waitFor(() => expect(toast()).toBe('Some items are out of stock — adjust your cart.'))
    await new Promise((r) => setTimeout(r, 1600))            // past "Added to cart"'s 1.4 s
    expect(toast()).toBe('Some items are out of stock — adjust your cart.')
  })
})
