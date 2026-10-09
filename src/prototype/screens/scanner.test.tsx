// @vitest-environment jsdom
// scanner.test.tsx — the barcode flows as people use them: scanning to pick
// an order (hardware scanner and the scan dialog), and receiving stock.
// jsdom has no camera, so the dialog's code field stands in for it.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { OrderDetail } from './order-detail.tsx'
import { ReceiveStockDialog } from './scanner.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const products = [
  { id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', cat: 'Beer', barcode: '2010000079195', stock: 50, available: 40, reserved: 10, unitsPerCase: 20, reorderQty: 24, price: 14.4 },
  { id: 'p2', sku: 'UJE-001', name: 'Ujë Rugove 0.5L × 12', cat: 'Water', barcode: '2010000474762', stock: 80, available: 80, reserved: 0, unitsPerCase: 12, reorderQty: 0, price: 3.6 },
  { id: 'p3', sku: 'ALK-001', name: 'Raki', cat: 'Spirits', barcode: '2010000553955', stock: 9, available: 9, reserved: 0, unitsPerCase: 1, reorderQty: 0, price: 9.5 },
]
const order = {
  id: 'ORD-1', apiId: 'u1', stage: 'picking', channel: 'Portal', total: 36.4, items: 3, placed: '09:00', placedAt: null,
  client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë' }, clientId: 'b1',
  lines: [{ sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', qty: 2, price: 14.4 }, { sku: 'UJE-001', name: 'Ujë Rugove 0.5L × 12', qty: 1, price: 3.6 }],
}

/** What a USB/Bluetooth scanner does: the code's keys within a few ms, then Enter. */
const hardwareScan = (code: string) => act(() => {
  for (const k of [...code, 'Enter']) window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
})

describe('pick list', () => {
  test('a hardware scanner ticks off one unit per scan; a wrong product warns', async () => {
    render(<OrderDetail order={order} role="warehouse" products={products} businesses={[]} onClose={() => {}} />)
    expect(screen.getByText(/0 of 2 lines picked/)).toBeTruthy()
    hardwareScan('2010000079195')
    expect(screen.getByText('Birra Peja 0.5L × 20: 1 of 2')).toBeTruthy()
    expect(screen.getByText('1/×2')).toBeTruthy()
    hardwareScan('2010000079195')
    hardwareScan('2010000079195')
    expect(screen.getByText('Birra Peja 0.5L × 20: all 2 already picked')).toBeTruthy()
    hardwareScan('2010000553955')
    expect(screen.getByText('Raki is not in this order')).toBeTruthy()
    hardwareScan('UJE-001') // the SKU works too
    expect(screen.getByText(/2 of 2 lines picked/)).toBeTruthy()
    expect(screen.getByText('Everything is picked — mark the order picked.')).toBeTruthy()
  })

  test('the scan dialog does the same with a typed code', () => {
    render(<OrderDetail order={order} role="warehouse" products={products} businesses={[]} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Scan to pick' }))
    const field = screen.getByLabelText('Barcode or SKU')
    fireEvent.change(field, { target: { value: '9999' } })
    fireEvent.submit(field.closest('form')!)
    expect(screen.getAllByText('Unknown code 9999').length).toBeGreaterThan(0)
    fireEvent.change(field, { target: { value: '2010000474762' } })
    fireEvent.submit(field.closest('form')!)
    expect(screen.getAllByText('Ujë Rugove 0.5L × 12: 1 of 1').length).toBeGreaterThan(0)
  })
})

describe('receive stock', () => {
  test('scan, adjust the quantity, add to stock; unknown codes explain what to do', async () => {
    const receive = vi.spyOn(api, 'receiveStock').mockResolvedValue({})
    render(<ReceiveStockDialog products={products} onClose={() => {}} />)
    const field = screen.getByLabelText('Barcode or SKU')
    fireEvent.change(field, { target: { value: '123' } })
    fireEvent.submit(field.closest('form')!)
    expect(screen.getByText(/No product has the code 123/)).toBeTruthy()

    fireEvent.change(field, { target: { value: '2010000079195' } })
    fireEvent.submit(field.closest('form')!)
    const qty = screen.getByLabelText('Quantity') as HTMLInputElement
    expect(qty.value).toBe('24') // its reorder quantity
    fireEvent.change(qty, { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to stock' }))
    await waitFor(() => expect(receive).toHaveBeenCalledWith('p1', 30, 'Scanned in'))
    expect(await screen.findByText('30 × Birra Peja 0.5L × 20 added')).toBeTruthy()
  })
})
