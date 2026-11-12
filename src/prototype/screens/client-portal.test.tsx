// @vitest-environment jsdom
// client-portal.test.tsx — the shop's portal as a shop uses it: a cart that can hold all
// the stock that is available (not half of it), and cancelled orders that say so in
// My orders, on the phone cards and on the Account page.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { ClientPortal } from './client-portal.tsx'

const biz = { id: 'b1', code: 'C-001', name: 'Market Liria', city: 'Prishtinë', tier: 'Gold', color: '#A8552B', limit: 6000, balance: 0, email: 'liria@shop.test', contact: 'Besnik' }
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
