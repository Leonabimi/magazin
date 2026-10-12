// @vitest-environment jsdom
// products.test.tsx — the product form: the cost is entered without VAT and
// the sale price with it, so the margin preview takes the VAT out of the price.
// What goods cost us is for fin.view: warehouse staff edit products without it.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { ProductForm, ProductsScreen } from './products.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })
const signedIn = () => { mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner' } } as never }
// A signed-in person, as GET /me describes them (backend/src/permissions.ts).
const signIn = (permissions: string[]) => { mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { live: true, type: 'staff', permissions } } as never }
const WAREHOUSE = ['inv.view', 'inv.edit', 'inv.receive', 'inv.adjust', 'inv.move', 'ord.view', 'log.view']
const MANAGER = ['inv.view', 'inv.edit', 'inv.receive', 'ord.view', 'ord.create', 'fin.view', 'log.view']

const preview = (label: string) => screen.getByText(label).nextElementSibling!.textContent

describe('product form', () => {
  test('labels say which price has VAT; the margin preview works without VAT', () => {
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
    render(<ProductForm initial={{ name: 'Ujë', sku: 'UJE-1', price: 3.6, cost: 3.2, vat: 18, cat: 'Water' }} onSubmit={() => {}} onClose={() => {}} />)
    expect(preview('Margin')).toBe('-4.9%')                 // 3.60 / 1.18 = 3.05 < 3.20
  })
})

describe('cost, margin and stock value are for fin.view', () => {
  // The server leaves cost_price out for warehouse staff, so the product has no cost.
  const product = { id: 'p1', name: 'Birra Peja 0.5L × 20', sku: 'BIR-001', price: 14.4, vat: 18, cat: 'Beer', stock: 100, par: 50, unit: 'case', unitsPerCase: 20 }

  test('a warehouse login sees no cost field, margin or stock value, and the form sends no cost', () => {
    signIn(WAREHOUSE)
    const onSubmit = vi.fn()
    render(<ProductForm initial={product} onSubmit={onSubmit} onClose={() => {}} />)
    expect(screen.queryByLabelText('Cost price excl. VAT (€)')).toBeNull()
    expect(screen.queryByText('Margin')).toBeNull()
    expect(screen.queryByText('Stock value')).toBeNull()
    expect(screen.queryByText(/NaN/)).toBeNull()
    expect(screen.getByLabelText('Sale price incl. VAT (€) *')).toBeTruthy()   // the rest of the form is still there
    expect(preview('Price excl. VAT')).toBe('€12.20')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: 14.4, vat: 18 }))
    expect(onSubmit.mock.calls[0][0].cost).toBeUndefined()
  })

  test('the same holds on the catalog screen when a warehouse login edits a product', () => {
    signIn(WAREHOUSE)
    render(<ProductsScreen products={[product]} setProducts={() => {}} open={product} setOpen={() => {}} />)
    expect(screen.getByLabelText('Sale price incl. VAT (€) *')).toBeTruthy()
    expect(screen.queryByLabelText('Cost price excl. VAT (€)')).toBeNull()
    expect(screen.queryByText('Margin')).toBeNull()
    expect(screen.queryByText('Stock value')).toBeNull()
  })

  test('the General Manager (fin.view) still sees and sends the cost', () => {
    signIn(MANAGER)
    const onSubmit = vi.fn()
    render(<ProductForm initial={{ ...product, cost: 10.2 }} onSubmit={onSubmit} onClose={() => {}} />)
    expect((screen.getByLabelText('Cost price excl. VAT (€)') as HTMLInputElement).value).toBe('10.2')
    expect(preview('Margin')).toBe('16.4%')
    expect(preview('Stock value')).toBe('€1,020')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ cost: 10.2 }))
  })

  test('a warehouse login edits a product\'s name: the request has no costPrice, it saves, and the cost stays', async () => {
    signIn(WAREHOUSE)
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({} as never)
    render(<ProductsScreen products={[product]} setProducts={() => {}} open={product} setOpen={() => {}} />)
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Birra Peja 0.5L × 24' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patch).toHaveBeenCalled())
    const [url, body] = patch.mock.calls[0] as [string, Record<string, unknown>]
    expect(url).toBe('/products/p1')
    expect(body).toMatchObject({ name: 'Birra Peja 0.5L × 24', salePrice: 14.4 })
    expect(body).not.toHaveProperty('costPrice')   // a blank or missing cost must never be sent as 0: that would clear it
  })

  test('the General Manager clearing the cost still sends 0, which clears it', async () => {
    signIn(MANAGER)
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({} as never)
    render(<ProductsScreen products={[{ ...product, cost: 10.2 }]} setProducts={() => {}} open={{ ...product, cost: 10.2 }} setOpen={() => {}} />)
    fireEvent.change(screen.getByLabelText('Cost price excl. VAT (€)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patch).toHaveBeenCalled())
    expect((patch.mock.calls[0] as [string, Record<string, unknown>])[1]).toMatchObject({ costPrice: 0 })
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
})
