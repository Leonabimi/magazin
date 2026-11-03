// @vitest-environment jsdom
// products.test.tsx — the product form: the cost is entered without VAT and
// the sale price with it, so the margin preview takes the VAT out of the price.
// Purchase price, margin and stock value at cost are for fin.view (Owner,
// General Manager, Finance); Warehouse edits products without them.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { ProductForm, ProductsScreen } from './products.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })
const signedIn = () => { mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner' } } as never }

const preview = (label: string) => screen.getByText(label).nextElementSibling!.textContent

describe('product form', () => {
  test('labels say which price has VAT; the margin preview works without VAT', () => {
    signedIn()
    const onSubmit = vi.fn()
    render(<ProductForm initial={null} onSubmit={onSubmit} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Birra Peja 0.5L × 20' } })
    fireEvent.change(screen.getByLabelText('Sale price incl. VAT (€) *'), { target: { value: '14.40' } })
    expect(preview('Margin')).toBe('—')                     // no cost yet
    fireEvent.change(screen.getByLabelText('Cost price excl. VAT (€)'), { target: { value: '10.20' } })
    // 18% by default: 14.40 / 1.18 = 12.20, and (12.20 − 10.20) / 12.20 = 16.4%
    expect(preview('Margin')).toBe('16.4%')
    expect(preview('Price excl. VAT')).toBe('€12.20')
    expect(preview('Stock value')).toBe('€1,020')           // 100 on hand at cost
    fireEvent.change(screen.getByLabelText('VAT rate'), { target: { value: '8' } })
    expect(preview('Margin')).toBe('23.5%')
    fireEvent.change(screen.getByLabelText('VAT rate'), { target: { value: '0' } })
    expect(preview('Margin')).toBe('29.2%')
    expect(preview('Price excl. VAT')).toBe('€14.40')
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: 14.4, cost: 10.2, vat: 0 }))
  })

  test('a cost above the net price shows a negative margin', () => {
    signedIn()
    render(<ProductForm initial={{ name: 'Ujë', sku: 'UJE-1', price: 3.6, cost: 3.2, vat: 18, cat: 'Water' }} onSubmit={() => {}} onClose={() => {}} />)
    expect(preview('Margin')).toBe('-4.9%')                 // 3.60 / 1.18 = 3.05 < 3.20
  })
})

const water = { id: 'p1', sku: 'UJE-001', name: 'Ujë 1L × 6', cat: 'Water', unit: 'case', unitsPerCase: 6, price: 14.4, cost: 10.2, vat: 18, stock: 40, reserved: 0, par: 20, reorderQty: 30, minOrder: 1 }

describe('editing a product', () => {
  test('the stock on hand is read-only on the server, with a hint to receive stock', () => {
    signedIn()
    render(<ProductForm initial={water} onSubmit={() => {}} onClose={() => {}} />)
    const stock = screen.getByLabelText(/Stock on hand/) as HTMLInputElement
    expect(stock.disabled).toBe(true)
    expect(stock.value).toBe('40')
    expect(screen.getByText(/Receive stock to change it/)).toBeTruthy()
    expect((screen.getByLabelText('Reorder qty') as HTMLInputElement).disabled).toBe(false)
  })
  test('a new product, or the offline demo, can still type the opening stock', () => {
    signedIn()
    render(<ProductForm initial={null} onSubmit={() => {}} onClose={() => {}} />)
    expect((screen.getByLabelText(/Stock on hand/) as HTMLInputElement).disabled).toBe(false)
    expect(screen.queryByText(/Receive stock to change it/)).toBeNull()
    cleanup(); mzApp.current = null
    render(<ProductForm initial={water} onSubmit={() => {}} onClose={() => {}} />)
    expect((screen.getByLabelText(/Stock on hand/) as HTMLInputElement).disabled).toBe(false)
  })
  test('the reorder quantity and a cleared cost go to the server', async () => {
    signedIn()
    const update = vi.spyOn(api, 'updateProduct').mockResolvedValue({} as never)
    render(<ProductsScreen products={[water]} setProducts={() => {}} open={water} setOpen={() => {}} />)
    fireEvent.change(screen.getByLabelText('Reorder qty'), { target: { value: '99' } })
    fireEvent.change(screen.getByLabelText('Cost price excl. VAT (€)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[0][1]).toMatchObject({ reorderQty: 99, cost: 0 })
  })
})

describe('case price', () => {
  const casePrice = () => preview('Case price')
  test('a price per case is the case price: €14.40, not €288 for 20 cases', () => {
    render(<ProductForm initial={{ ...water, unitsPerCase: 20 }} onSubmit={() => {}} onClose={() => {}} />)
    expect(casePrice()).toBe('€14.40')
  })
  test('a price per bottle times the bottles in a case', () => {
    render(<ProductForm initial={{ ...water, unit: 'bottle', price: 0.6, unitsPerCase: 24 }} onSubmit={() => {}} onClose={() => {}} />)
    expect(casePrice()).toBe('€14.40')
    fireEvent.change(screen.getByLabelText('Units per case'), { target: { value: '' } })
    expect(casePrice()).toBe('—')
  })
})

describe('a refused save', () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Dup test' } })
    fireEvent.change(screen.getByLabelText('SKU'), { target: { value: 'BIR-001' } })
    fireEvent.change(screen.getByLabelText('Sale price incl. VAT (€) *'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
  }
  test('keeps the form open with what was typed, and says why', async () => {
    signedIn()
    vi.spyOn(api, 'createProduct').mockRejectedValue(new Error('SKU "BIR-001" already exists'))
    const setOpen = vi.fn()
    render(<ProductsScreen products={[water]} setProducts={() => {}} open={true} setOpen={setOpen} />)
    fill()
    await waitFor(() => expect(api.createProduct).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(setOpen).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Product name *') as HTMLInputElement).value).toBe('Dup test')
    expect((screen.getByLabelText('SKU') as HTMLInputElement).value).toBe('BIR-001')
  })
  test('a saved product closes the form', async () => {
    signedIn()
    vi.spyOn(api, 'createProduct').mockResolvedValue({} as never)
    const setOpen = vi.fn()
    render(<ProductsScreen products={[water]} setProducts={() => {}} open={true} setOpen={setOpen} />)
    fill()
    await waitFor(() => expect(setOpen).toHaveBeenCalledWith(false))
  })

  test('Warehouse (no fin.view): no cost, margin or stock value, and saving sends no cost', async () => {
    mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'employee', permissions: ['inv.view', 'inv.edit', 'inv.receive'] } } as never
    const onSubmit = vi.fn()
    render(<ProductForm initial={{ name: 'Ujë', sku: 'UJE-1', price: 3.6, cost: 0, vat: 18, cat: 'Water' }} onSubmit={onSubmit} onClose={() => {}} />)
    expect(screen.queryByLabelText('Cost price excl. VAT (€)')).toBeNull()
    expect(screen.queryByText('Margin')).toBeNull()
    expect(screen.queryByText('Stock value')).toBeNull()
    expect(preview('Price excl. VAT')).toBe('€3.05')                    // the sale price is theirs to see
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit.mock.calls[0][0].cost).toBeUndefined()
    // …so the request carries no costPrice at all (the server refuses one from them).
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({})
    await api.updateProduct('p1', onSubmit.mock.calls[0][0])
    expect(patch.mock.calls[0][1]).not.toHaveProperty('costPrice')
  })
})

describe('products: offline sample and refusals', () => {
  test('offline, an edit changes the product on the device and keeps what is reserved', () => {
    const set = vi.fn()
    render(<ProductsScreen products={[{ ...water, reserved: 6 }]} setProducts={set} open={water} setOpen={() => {}} />)
    fireEvent.change(screen.getByLabelText('Reorder qty'), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const [edited] = set.mock.calls[0][0]([{ ...water, reserved: 6 }])
    expect(edited).toMatchObject({ sku: water.sku, reserved: 6 })
  })

  test('a removal the server refuses (stock still reserved) is said in words', async () => {
    signedIn()
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'deleteProduct').mockRejectedValue(new ApiError(400, 'BAD_REQUEST', 'product has reserved stock on open orders — cancel those orders first'))
    render(<ProductsScreen products={[water]} setProducts={() => {}} open={false} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: `Remove ${water.name}` }))
    fireEvent.click(document.querySelector('.prod-tile')!.querySelector<HTMLButtonElement>('.btn-danger') ?? screen.getAllByRole('button', { name: 'Remove' }).at(-1)!)
    await waitFor(() => expect(said).toEqual(['product has reserved stock on open orders — cancel those orders first']))
    off()
  })

  test('a category rename the server refuses is said in words', async () => {
    signedIn()
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'updateProduct').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'missing permission inv.edit'))
    render(<ProductsScreen products={[water]} setProducts={() => {}} open={false} setOpen={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Categories' }))
    fireEvent.change(screen.getByLabelText(`Rename ${water.cat}`), { target: { value: 'Ujëra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(said).toEqual(['missing permission inv.edit']))
    off()
  })
})
