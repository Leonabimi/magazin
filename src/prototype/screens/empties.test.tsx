// @vitest-environment jsdom
// empties.test.tsx — the empties dialog: shows a shop's crates, saves a count,
// lists the history; the shop's own list is read-only.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { EmptiesDialog, EmptiesList } from './empties.tsx'

const bal = (qty: number) => ({ business_id: 'b1', business_name: 'Bar Liria', product_id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', deposit: 3, qty, value: qty * 3 })

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('empties', () => {
  test('the list shows each product, the total and what it is worth', () => {
    render(<EmptiesList balances={[bal(4)]} />)
    expect(screen.getAllByText('Birra Peja 0.5L × 20').length).toBe(1)
    expect(screen.getByText('Total')).toBeTruthy()
    expect(document.body.textContent).toContain('12')
  })
  test('nothing held says so', () => {
    render(<EmptiesList balances={[]} />)
    expect(screen.getByText('No empties to give back.')).toBeTruthy()
  })
  test('a count is saved for the chosen product, then the balance reloads', async () => {
    mzApp.current = { live: true } as never
    const empties = vi.spyOn(api, 'empties').mockResolvedValue({ balances: [bal(4)], total: { qty: 4, value: 12 } })
    vi.spyOn(api, 'emptiesHistory').mockResolvedValue([{ id: 'm1', kind: 'delivered', qty: 4, note: null, at: '2026-10-08 09:00:00', product_id: 'p1', name: 'Birra Peja 0.5L × 20', order_code: 'ORD-1', by_name: 'Ilir' }])
    const count = vi.spyOn(api, 'countEmpties').mockResolvedValue([bal(6)])
    const changed = vi.fn()
    render(<EmptiesDialog biz={{ id: 'b1', name: 'Bar Liria' }} returnable={[{ id: 'p1', name: 'Birra Peja 0.5L × 20' }]} onClose={() => {}} onChanged={changed} />)
    await waitFor(() => expect(screen.getByText(/ORD-1/)).toBeTruthy())
    const save = screen.getByText('Save count') as HTMLButtonElement
    expect(save.disabled).toBe(true)                              // nothing entered yet
    fireEvent.change(screen.getByPlaceholderText('4'), { target: { value: '6' } })
    fireEvent.click(save)
    await waitFor(() => expect(count).toHaveBeenCalledWith('b1', 'p1', 6, ''))
    expect(changed).toHaveBeenCalled()
    await waitFor(() => expect(empties).toHaveBeenCalledTimes(2))
  })
})
