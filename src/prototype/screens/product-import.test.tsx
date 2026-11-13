// @vitest-environment jsdom
// product-import.test.tsx — the catalog export and import as each role gets
// them: purchase prices only for fin.view (Owner, General Manager, Finance).
// Warehouse exports and gets the template without the cost column, and a file
// of theirs that carries costs is stopped before anything is sent. Files stopped
// before sending (too big, no SKU column, no rows), over 50 wrong rows, an import
// the server turns down, refusals with no reason, and one that goes through.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { Product } from '../../api.ts'
import { mzApp } from '../runtime.ts'

const csv = vi.hoisted(() => ({ rows: [] as unknown[][] }))
vi.mock('../invoice-print.ts', async (orig) => ({ ...(await orig<object>()), downloadCsv: (_: string, rows: unknown[][]) => { csv.rows = rows } }))
const { ExportProductsButton, ImportProductsModal } = await import('./product-import.tsx')

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null; csv.rows = [] })
const as = (user: Record<string, unknown>) => { mzApp.current = { live: true, reload: vi.fn(async () => {}), user } as never }
const owner = { type: 'owner' }
const warehouse = { type: 'employee', permissions: ['inv.view', 'inv.edit', 'inv.receive'] }
const product = { sku: 'BEV-1', name: 'Birra Peja', cat: 'Beer', price: 16.8, vat: 18, cost: 11.2, stock: 48, par: 12, unit: 'case', unitsPerCase: 24, brand: 'Peja', volume: '33cl' } as unknown as Product

const upload = (text: string) => {
  const input = document.querySelector('input[type=file]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [new File([text], 'catalog.csv', { type: 'text/csv' })] } })
}

describe('catalog export and import, by role', () => {
  test('the owner exports the purchase price; the warehouse gets the same file without that column', () => {
    as(owner)
    render(<ExportProductsButton products={[product]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(csv.rows[0]).toContain('cost excl. vat')
    expect(csv.rows[1]).toContain(11.2)
    cleanup()
    as(warehouse)
    render(<ExportProductsButton products={[product]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(csv.rows[0]).not.toContain('cost excl. vat')
    expect(csv.rows[1]).not.toContain(11.2)
    expect(csv.rows[0]).toHaveLength(12)
    expect(csv.rows[1]).toHaveLength(12)
  })

  test('the warehouse template has no cost column', () => {
    as(warehouse)
    render(<ImportProductsModal onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download the template' }))
    expect(csv.rows[0]).not.toContain('cost excl. vat')
    expect(csv.rows.every((r) => r.length === 12)).toBe(true)
  })

  test('a warehouse file with purchase prices is stopped before it is sent; without them it is checked as usual', async () => {
    as(warehouse)
    const check = vi.spyOn(api, 'importProducts').mockResolvedValue({ applied: false, created: 0, updated: 1, errors: [] })
    render(<ImportProductsModal onClose={() => {}} />)
    upload('sku,name,cost excl. vat\nBEV-1,Birra Peja,11.20\n')
    expect(await screen.findByText(/This file has purchase prices/)).toBeTruthy()
    expect(check).not.toHaveBeenCalled()
    upload('sku,name,cost excl. vat\nBEV-1,Birra Peja,\n')
    await waitFor(() => expect(check).toHaveBeenCalledWith([expect.objectContaining({ sku: 'BEV-1' })], true))
  })
})

describe('catalog import refused', () => {
  test('a check the server refuses, then an import with no signal, are said in the dialog', async () => {
    as(owner)
    vi.spyOn(api, 'importProducts')
      .mockRejectedValueOnce(new ApiError(413, 'TOO_LARGE', 'The file has more than 5,000 rows'))
      .mockResolvedValueOnce({ applied: false, created: 1, updated: 0, errors: [] })
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'cannot reach API'))
    const close = vi.fn()
    render(<ImportProductsModal onClose={close} />)
    upload('sku,name,price incl. vat\nBEV-9,Raki,9.50\n')
    expect(await screen.findByText('The file has more than 5,000 rows')).toBeTruthy()
    upload('sku,name,price incl. vat\nBEV-9,Raki,9.50\n')
    fireEvent.click(await screen.findByRole('button', { name: /Import 1 product/ }))
    expect(await screen.findByText("Can't reach the server — try again when you're online.")).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
  })
})

describe('catalog import: the file itself', () => {
  const pickFile = (file: File | null) => {
    const input = document.querySelector('input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: file ? [file] : [] } })
  }

  test('no file picked does nothing; too big, no SKU column, or a header with no rows are stopped before sending', async () => {
    as(owner)
    const check = vi.spyOn(api, 'importProducts')
    render(<ImportProductsModal onClose={() => {}} />)
    pickFile(null)
    expect(screen.getByText('Choose a CSV file')).toBeTruthy()
    const big = new File(['sku\n'], 'huge.csv', { type: 'text/csv' })
    Object.defineProperty(big, 'size', { value: 6_000_000 })
    pickFile(big)
    expect(await screen.findByText('That file is over 5 MB — split it into smaller files.')).toBeTruthy()
    expect(screen.getByText('huge.csv — choose another')).toBeTruthy()
    upload('name,price incl. vat\nRaki,9.50\n')
    expect(await screen.findByText(/No product code \(SKU\) column found/)).toBeTruthy()
    upload('sku,name\n')
    expect(await screen.findByText('The file has a header row but no products.')).toBeTruthy()
    expect(check).not.toHaveBeenCalled()
  })

  test('while checking it says so; over 50 wrong rows: the first 50 and how many more; nothing to import', async () => {
    as(owner)
    let answer!: (r: unknown) => void
    vi.spyOn(api, 'importProducts').mockReturnValue(new Promise((r) => { answer = r }) as never)
    render(<ImportProductsModal onClose={() => {}} />)
    upload('sku,name,price incl. vat\n' + Array.from({ length: 53 }, (_, i) => `X-${i},,x`).join('\n') + '\n')
    expect(await screen.findByText('Checking 53 rows…')).toBeTruthy()
    answer({ applied: false, created: 0, updated: 0, errors: Array.from({ length: 53 }, (_, i) => ({ row: i + 2, message: 'price must be a number' })) })
    expect(await screen.findByText('…and 3 more.')).toBeTruthy()
    expect(document.querySelectorAll('.import-errors li')).toHaveLength(50)
    expect((screen.getByRole('button', { name: /Import 0 products/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  test('a check refused with no reason; an import the server turns down shows its rows; one with no reason; one that goes through', async () => {
    as(owner)
    const close = vi.fn()
    vi.spyOn(api, 'importProducts')
      .mockRejectedValueOnce(new Error(''))
      .mockResolvedValueOnce({ applied: false, created: 2, updated: 0, errors: [] })
      .mockResolvedValueOnce({ applied: false, created: 0, updated: 0, errors: [{ row: 3, message: 'BEV-9 was added by someone else meanwhile' }] })
      .mockResolvedValueOnce({ applied: false, created: 2, updated: 0, errors: [] })
      .mockRejectedValueOnce(new Error(''))
      .mockResolvedValueOnce({ applied: true, created: 2, updated: 0, errors: [] })
    const said: string[] = []
    const { registerToast } = await import('../runtime.ts')
    const off = registerToast((m: string) => { said.push(m); return 1 })
    render(<ImportProductsModal onClose={close} />)
    const file = 'sku,name,price incl. vat\nBEV-9,Raki,9.50\nBEV-10,Verë,7\n'
    upload(file)
    expect(await screen.findByText('Could not check the file')).toBeTruthy()
    upload(file)
    fireEvent.click(await screen.findByRole('button', { name: /Import 2 products/ }))
    expect(await screen.findByText(/Row 3/)).toBeTruthy()
    upload(file)
    fireEvent.click(await screen.findByRole('button', { name: /Import 2 products/ }))
    expect(await screen.findByText('Import failed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Import 2 products/ }))
    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(said).toEqual(['Catalog imported: 2 new, 0 updated'])
    expect(mzApp.current!.reload).toHaveBeenCalled()
    off()
  })

  test('a product with no purchase price or barcode exports empty cells', () => {
    as(owner)
    render(<ExportProductsButton products={[{ ...product, cost: 0 } as Product]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(csv.rows[1][5]).toBe('')
    expect(csv.rows[1][11]).toBe('')
  })
})
