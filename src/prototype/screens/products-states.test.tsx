// @vitest-environment jsdom
// products-states.test.tsx — Products in its other states: an empty catalog
// (offline and live, with Import); a view opened from a bookmarked URL (table,
// newest first; filters it doesn't know fall back); out / low / OK in the table;
// a product with a picture, one inactive; a tile opened from the keyboard; a
// category renamed while it is the filter; refusals with no reason; and the
// offline sample adding or editing with fields left empty.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { ProductForm, ProductsScreen } from './products.tsx'

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null; off(); said.length = 0; window.history.replaceState(null, '', '/') })
const live = () => {
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner' } } as never
  off = registerToast((m: string) => { said.push(m); return 1 })
}
const P = (o: Record<string, unknown>) => ({ id: 'p1', sku: 'UJE-001', name: 'Ujë Rugove', cat: 'Water', price: 3.6, cost: 2, vat: 8, stock: 40, reserved: 0, par: 20, ...o })
const catalog = [
  P({}),
  P({ id: 'p2', sku: 'BIR-001', name: 'Birra Peja', cat: 'Beer', stock: 0, createdAt: '2026-10-01 08:00:00', image: 'https://img.test/peja.png' }),
  P({ id: 'p3', sku: 'VER-001', name: 'Verë Stone Castle', cat: 'Wine', stock: 5, par: 10, createdAt: '2026-10-20 08:00:00', active: false }),
]

describe('an empty catalog', () => {
  test('offline it only offers to add; live it also offers Import', () => {
    render(<ProductsScreen products={[]} setProducts={() => {}} open={false} setOpen={() => {}} />)
    expect(screen.getByText("Add the products you stock. They'll appear in your clients' portal so they can browse and order.")).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull()
    cleanup()
    live()
    render(<ProductsScreen products={[]} setProducts={() => {}} open={false} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(screen.getByText('Import products')).toBeTruthy()
  })
})

describe('the list', () => {
  test('a bookmarked view: the table, newest first, with Out, Low and OK; unknown filters fall back to all', () => {
    window.history.replaceState(null, '', '/?view=table&sort=newest&stock=bogus&time=bogus')
    render(<ProductsScreen products={catalog} setProducts={() => {}} open={false} setOpen={() => {}} />)
    const rows = [...document.querySelectorAll('.prod-table tbody tr')].map((r) => [r.querySelector('td:nth-child(2) div')!.textContent, r.querySelector('td:nth-child(8)')!.textContent])
    expect(rows).toEqual([['Verë Stone Castle', 'Low'], ['Birra Peja', 'Out'], ['Ujë Rugove', 'OK']])
    expect(screen.getByText('3 products', { selector: '.fmeta span' })).toBeTruthy()
  })

  test('tiles: a picture instead of the icon, inactive ones marked; Enter opens one, other keys do not', () => {
    const setOpen = vi.fn()
    render(<ProductsScreen products={catalog} setProducts={() => {}} open={false} setOpen={setOpen} />)
    const tile = (name: string) => [...document.querySelectorAll<HTMLElement>('.prod-tile')].find((x) => x.textContent!.includes(name))!
    expect(tile('Birra Peja').querySelector<HTMLElement>('.prod-ic')!.style.backgroundImage).toContain('peja.png')
    expect(tile('Verë Stone Castle').textContent).toContain('Inactive · hidden from clients')
    fireEvent.keyDown(tile('Ujë Rugove'), { key: 'Tab' })
    expect(setOpen).not.toHaveBeenCalled()
    fireEvent.keyDown(tile('Ujë Rugove'), { key: 'Enter' })
    expect(setOpen).toHaveBeenCalledWith(expect.objectContaining({ sku: 'UJE-001' }))
  })

  test('a category renamed while it is the filter: the filter follows (offline sample)', () => {
    let products = catalog
    const set = vi.fn((fn) => { products = fn(products) })
    const { rerender } = render(<ProductsScreen products={products} setProducts={set} open={false} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Water/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Categories' }))
    fireEvent.change(screen.getByLabelText('Rename Water'), { target: { value: 'Ujëra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    rerender(<ProductsScreen products={products} setProducts={set} open={false} setOpen={() => {}} />)
    expect(new URLSearchParams(window.location.search).get('cat')).toBe('Ujëra')
    expect(document.querySelectorAll('.prod-tile')).toHaveLength(1)
  })
})

describe('refusals with no reason', () => {
  test('a save, a removal and a rename each say what failed', async () => {
    live()
    vi.spyOn(api, 'updateProduct').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'deleteProduct').mockRejectedValue(new Error(''))
    const { rerender } = render(<ProductsScreen products={[catalog[0]]} setProducts={() => {}} open={catalog[0]} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(said).toEqual(['Save failed']))
    rerender(<ProductsScreen products={[catalog[0]]} setProducts={() => {}} open={false} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ujë Rugove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(said).toEqual(['Save failed', 'Delete failed']))
    fireEvent.click(screen.getByRole('button', { name: 'Categories' }))
    fireEvent.change(screen.getByLabelText('Rename Water'), { target: { value: 'Ujëra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(said.at(-1)).toBe('Rename failed'))
  })
})

describe('the offline sample', () => {
  test('a product added with stock and par left empty gets 0 and 100; an edit of one with nothing reserved keeps 0', () => {
    let products = [{ ...catalog[0], reserved: undefined }]
    const set = vi.fn((fn) => { products = fn(products) })
    const { rerender } = render(<ProductsScreen products={products} setProducts={set} open={true} setOpen={() => {}} />)
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Coca-Cola 0.33L × 24' } })
    fireEvent.change(screen.getByLabelText('Sale price incl. VAT (€) *'), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText('Stock on hand'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Par (low-stock alert)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    expect(products[1]).toMatchObject({ name: 'Coca-Cola 0.33L × 24', sku: 'SKU-1002', stock: 0, par: 100, reserved: 0 })
    rerender(<ProductsScreen products={products} setProducts={set} open={products[0]} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(products[0].reserved).toBe(0)
  })
})

describe('the product form', () => {
  test('a picture shows; a category of its own is kept first; empty numbers get their defaults', () => {
    live()
    const onSubmit = vi.fn()
    render(<ProductForm initial={{ name: 'Kafe turke', sku: 'KAF-1', price: 4, cat: 'Coffee & tea (own)', image: 'https://img.test/kafe.png' }} onSubmit={onSubmit} onClose={() => {}} />)
    expect(document.querySelector<HTMLElement>('.pf-image')!.style.backgroundImage).toContain('kafe.png')
    const cat = screen.getByLabelText('Category *') as HTMLSelectElement
    expect(cat.options[0].value).toBe('Coffee & tea (own)')
    for (const label of ['Cost price excl. VAT (€)', 'Par (low-stock alert)', 'Reorder qty', 'Min. order qty', 'Units per case']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: '' } })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ cost: 0, par: 0, reorderQty: 0, minOrder: 1, unitsPerCase: 1, abv: 0, weight: 0 })
  })
})
