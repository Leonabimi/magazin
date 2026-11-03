// @vitest-environment jsdom
// toasts.sq.test.tsx — in Albanian the messages after saving or removing a product or a shop are
// Albanian too (they were English sentences built by hand), and so are the offline Invoices
// screen's tabs and heading, and the order drawer's "few left" and "not in the catalog"
// (they were plain English). The language is fixed when the
// modules load, so it is chosen before importing them.
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

let api: typeof import('../../api.ts').default
let runtime: typeof import('../runtime.ts')
let ProductsScreen: typeof import('./products.tsx').ProductsScreen
let BusinessesScreen: typeof import('./businesses.tsx').BusinessesScreen
let stageLabel: typeof import('../data.tsx').stageLabel
let InvoicesScreen: typeof import('./invoices.tsx').InvoicesScreen
let OrderDetail: typeof import('./order-detail.tsx').OrderDetail
let SEED_ORDERS: typeof import('../data.tsx').SEED_ORDERS
const toasts: string[] = []

beforeAll(async () => {
  localStorage.setItem('mz_lang', 'sq')
  api = (await import('../../api.ts')).default
  runtime = await import('../runtime.ts')
  ;({ ProductsScreen } = await import('./products.tsx'))
  ;({ BusinessesScreen } = await import('./businesses.tsx'))
  ;({ stageLabel, SEED_ORDERS } = await import('../data.tsx'))
  ;({ InvoicesScreen } = await import('./invoices.tsx'))
  ;({ OrderDetail } = await import('./order-detail.tsx'))
  runtime.registerToast((msg: string) => { toasts.push(msg) })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toasts.length = 0 })

const prod = { id: 'p1', sku: 'PIJ-001', name: 'Coca-Cola', cat: 'Soft drinks', unit: 'case', price: 14.4, cost: 10, vat: 18, stock: 5, reserved: 0, par: 2, reorderQty: 3, minOrder: 1, unitsPerCase: 24 }
const shop = { id: 'b1', code: 'C-1', name: 'Market Liria', city: 'Prishtinë', tier: 'Gold', contact: '', email: '', phone: '', address: '', vatId: '', vatNumber: '', kind: 'business', notes: '', terms: 30, limit: 1000, balance: 0, color: '#A8552B' }
const live = () => { runtime.mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner', permissions: [] } } as never }

test('a stage that is not a pipeline step is named in Albanian', () => {
  expect(stageLabel('cancelled')).toBe('Anuluar')
})

test('product saved and removed', async () => {
  live()
  vi.spyOn(api, 'updateProduct').mockResolvedValue({} as never)
  vi.spyOn(api, 'deleteProduct').mockResolvedValue({} as never)
  const { rerender } = render(<ProductsScreen products={[prod]} setProducts={() => {}} open={prod} setOpen={() => {}} />)
  fireEvent.click(screen.getAllByRole('button').find(b => /Ruaj/.test(b.textContent || ''))!)
  await waitFor(() => expect(toasts).toContain('Coca-Cola u përditësua'))
  rerender(<ProductsScreen products={[prod]} setProducts={() => {}} open={false} setOpen={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Hiq Coca-Cola' }))
  fireEvent.click(screen.getByRole('button', { name: 'Hiq' }))
  await waitFor(() => expect(toasts).toContain('Coca-Cola u hoq'))
})

test('shop removed', async () => {
  live()
  vi.spyOn(api, 'deleteBusiness').mockResolvedValue({} as never)
  vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
  render(<BusinessesScreen businesses={[shop] as never} setBusinesses={() => {}} products={[]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Hiq Market Liria' }))
  fireEvent.click(screen.getByRole('button', { name: 'Hiq' }))
  await waitFor(() => expect(toasts).toContain('Market Liria u hoq'))
})

test('the offline Invoices screen: tabs and heading in Albanian', () => {
  render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
  const tabs = [...document.querySelectorAll('.seg button')].map((b) => b.textContent!.replace(/ \(\d+\)$/, ''))
  expect(tabs).toEqual(['Të gjitha', 'Drafte', 'E hapur', 'Paguar'])
  expect(document.body.textContent).toContain('pagesa brenda 30 ditëve')
  expect(document.body.textContent).not.toMatch(/NET 30|invoices ·/)
})

test("the order drawer: a line short of stock, and one no longer in the catalog, in Albanian", () => {
  const order = { id: 'ORD-1', apiId: 'a1', clientId: 'b1', client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë' }, total: 20, items: 3, placed: '09:00', stage: 'picking',
    lines: [{ sku: 'PIJ-001', name: 'Coca-Cola', qty: 9, price: 14.4 }, { sku: 'OLD-1', name: 'Lëng i vjetër', qty: 1, price: 4 }] }
  render(<OrderDetail order={order} role="warehouse" products={[prod]} businesses={[]} onClose={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Plani' }))
  expect(document.body.textContent).toContain('Nuk janë më në katalog: Lëng i vjetër')
  fireEvent.click(screen.getByRole('button', { name: 'Rreshtat' }))
  expect(document.body.textContent).toContain('Pak · kanë mbetur 5')
})
