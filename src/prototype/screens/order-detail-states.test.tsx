// @vitest-environment jsdom
// order-detail-states.test.tsx — the order drawer in the states a demo order
// doesn't have: lines at a discount, short of stock, or for a product that left
// the catalog (on Lines and on the warehouse Layout); ticking a pick line on and
// off; a shop with no city; the timeline of a cancelled order; a receipt still
// waiting to be reported, whose print fails; and a cancel that is called off.
// The shop's account with nothing overdue.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'

const printReceipt = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../receipt-print.ts', async (orig) => ({ ...(await orig<object>()), printReceipt }))
vi.mock('./leaflet-map.tsx', () => ({ RouteMap: () => null }))
const { OrderDetail } = await import('./order-detail.tsx')

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null; off(); said.length = 0 })
const as = (type: string, permissions: string[] = []) => {
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type, permissions } } as never
  off = registerToast((m: string) => { said.push(m); return 1 })
}
const products = [
  { id: 'p1', sku: 'BIR-001', name: 'Birra Peja', cat: 'Beer', stock: 3, price: 14.4 },
  { id: 'p2', sku: 'UJE-001', name: 'Ujë Rugove', cat: 'Water', stock: 80, price: 3.6 },
]
const order = (o: Record<string, unknown> = {}) => ({
  id: 'ORD-30157', apiId: 'a1', clientId: 'b1', client: { id: 'b1', name: 'Market Liria', city: '', color: '#345' }, total: 80, items: 9, placed: '09:00',
  placedAt: '2026-10-12T07:00:00Z', deliveryDate: null, channel: 'Portal', priority: 'Normal', notes: '', driver: null,
  lines: [
    { sku: 'BIR-001', name: 'Birra Peja', qty: 5, price: 13.68, listPrice: 14.4, discountPct: 5 },
    { sku: 'UJE-001', name: 'Ujë Rugove', qty: 2, price: 3.6 },
    { sku: 'OLD-001', name: 'Lëng i vjetër', qty: 2, price: 4 },
  ],
  approvedAt: null, invoicedAt: null, pickedAt: null, deliveredAt: null, stage: 'picking', ...o,
})
const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('the order drawer', () => {
  test('Lines: a discount shows the list price; short stock says how many are left; a product no longer in the catalog shows —', () => {
    as('owner')
    render(<OrderDetail order={order()} role="manager" products={products} businesses={[]} onClose={() => {}} />)
    tab('Lines')
    const rows = [...document.querySelectorAll('tbody tr')].map((r) => r.textContent)
    expect(rows.find((r) => r!.includes('Birra Peja'))).toMatch(/€14\.40.*€13\.68/)
    expect(rows.find((r) => r!.includes('Birra Peja'))).toContain('Low · 3 left')
    expect(rows.find((r) => r!.includes('Lëng i vjetër'))).toContain('—')
    tab('Customer')
    expect(document.querySelector('.od-drawer')!.textContent).toContain('City—')
  })

  test('the warehouse: a pick line ticked on and off; the layout names what is not in the catalog', () => {
    as('staff', ['inv.view'])
    render(<OrderDetail order={order()} role="warehouse" products={products} businesses={[]} onClose={() => {}} />)
    const box = () => document.querySelector<HTMLInputElement>('.od-drawer input[type=checkbox]')!
    fireEvent.click(box()); expect(box().checked).toBe(true)
    fireEvent.click(box()); expect(box().checked).toBe(false)
    tab('Layout')
    expect(screen.getByText('Not in the current catalog: Lëng i vjetër')).toBeTruthy()
  })

  test('a cancelled order: the steps it reached, with their times or —, and Cancelled; a cancel called off does nothing', () => {
    as('owner')
    const onCancel = vi.fn()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { rerender } = render(<OrderDetail order={order({ stage: 'pending' })} role="manager" products={products} businesses={[]} onClose={() => {}} onCancel={onCancel} onAdvance={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel order' }))
    expect(onCancel).not.toHaveBeenCalled()
    rerender(<OrderDetail order={order({ stage: 'cancelled', approvedAt: '2026-10-12T08:00:00Z' })} role="manager" products={products} businesses={[]} onClose={() => {}} />)
    tab('Timeline')
    const text = document.querySelector('.od-drawer')!.textContent!
    expect(text).toContain('Cancelled')
    expect(text).toMatch(/Approved.*12 Oct/)
  })

  test("the shop's account with nothing overdue: None, and open invoices summed even with no balance given; a cancelled invoice left out", () => {
    as('owner', ['fin.view'])
    const invoices = [
      { id: 'i1', code: 'INV-1', business_id: 'b1', order_id: 'a1', status: 'open', overdue: false, balance: 20 },
      { id: 'i2', code: 'INV-2', business_id: 'b1', order_id: 'x', status: 'open', overdue: false },
      { id: 'i3', code: 'INV-3', business_id: 'b1', order_id: 'y', status: 'void', overdue: true, balance: 99 },
    ]
    const o = { ...order({ stage: 'delivered', deliveredAt: '2026-10-12T12:00:00Z' }), clientId: undefined, client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#345' } }
    render(<OrderDetail order={o} role="manager" products={[{ ...products[0], available: undefined }, products[1]]} businesses={[{ id: 'b1', name: 'Market Liria', balance: 0 }]} invoices={invoices} onClose={() => {}} />)
    expect(document.querySelector('.od-drawer')!.textContent).toContain('No overdue invoices')
    tab('Customer')
    const text = document.querySelector('.od-drawer')!.textContent!
    expect(text).toContain('Open invoices2 · €20.00')
    expect(text).toContain('OverdueNone')
    expect(text).toContain('Payment termspay within 30 days')
    expect(text).not.toContain('Tier')
  })

  test('a receipt still waiting to be reported (no NUIKF yet): OFFLINE; a print that fails says why', async () => {
    as('staff', ['fin.view'])
    vi.spyOn(api, 'invoice').mockResolvedValue({ invoice: null, payments: [] } as never)
    vi.spyOn(api, 'fiscalReceipts').mockResolvedValue([{ id: 'r1', code: 'FR-00013', number: 13, daily_no: 4, kind: 'regular', total: 9.6, mode: 'test', status: 'pending', nuikf: null, cancelled_by: null }] as never)
    printReceipt.mockRejectedValueOnce(new Error('The printer is offline'))
    render(<OrderDetail order={order({ stage: 'delivered', deliveredAt: '2026-10-12T12:00:00Z' })} role="finance" products={products} businesses={[]} onClose={() => {}} />)
    const receipt = await waitFor(() => { const r = document.querySelector<HTMLElement>('.od-receipt'); expect(r).toBeTruthy(); return r! })
    expect(receipt.textContent).toContain('OFFLINE')
    expect(receipt.textContent).not.toContain('NUIKF')
    fireEvent.click([...receipt.querySelectorAll('button')].find((b) => b.textContent!.includes('Print'))!)
    await waitFor(() => expect(said).toEqual(['The printer is offline']))
  })
})
