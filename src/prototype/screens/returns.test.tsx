// @vitest-environment jsdom
// returns.test.tsx — goods given back at delivery, as people use them: the
// driver enters returns on the Proof tab (credited before the cash), the
// warehouse checks the truck, and the owner reads the month's report.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { OrderDetail } from './order-detail.tsx'
import { ReturnsScreen } from './returns.tsx'
import type { ReturnRecord } from '../returns.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const order = {
  id: 'ORD-1', apiId: 'u1', stage: 'delivery', channel: 'Portal', total: 32.4, items: 3, placed: '09:00', placedAt: null,
  client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë', contact: 'Arben' }, clientId: 'b1',
  lines: [{ sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', qty: 2, price: 14.4 }, { sku: 'UJE-001', name: 'Ujë Rugove 0.5L × 12', qty: 1, price: 3.6 }],
}

describe('the driver\'s Proof tab', () => {
  test('returns are entered per line, show what is left to pay, and go with the delivery', () => {
    mzApp.current = { live: false } as never
    const onAdvance = vi.fn()
    render(<OrderDetail order={order} role="driver" products={[]} businesses={[]} onClose={() => {}} onAdvance={onAdvance} />)
    fireEvent.click(screen.getByRole('button', { name: 'Proof' }))
    fireEvent.change(screen.getByLabelText('Returned: Birra Peja 0.5L × 20'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Reason: Birra Peja 0.5L × 20'), { target: { value: 'damaged' } })
    expect(screen.getByText('To pay').parentElement!.textContent).toContain('18')       // 32.40 − 14.40
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delivery' }))
    expect(onAdvance.mock.calls[0][1].returns).toEqual({ 'BIR-001': { qty: '1', reason: 'damaged' } })
  })
  test('more returned than delivered blocks the confirmation', () => {
    mzApp.current = { live: false } as never
    render(<OrderDetail order={order} role="driver" products={[]} businesses={[]} onClose={() => {}} onAdvance={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Proof' }))
    fireEvent.change(screen.getByLabelText('Returned: Ujë Rugove 0.5L × 12'), { target: { value: '2' } })
    expect(screen.getByRole('alert').textContent).toBe('More returned than delivered.')
    expect((screen.getByRole('button', { name: 'Confirm delivery' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

const ret = (o: Partial<ReturnRecord>): ReturnRecord => ({
  id: 'r1', order_id: 'u1', order_code: 'ORD-1', business_id: 'b1', business_name: 'Market Liria', product_id: 'p1', sku: 'BIR-001', name: 'Birra Peja',
  qty: 3, unit_price: 14.4, value: 43.2, reason: 'refused', restock: true, credit_note_id: 'c1', credit_note_code: 'CN-2026-00007',
  recorded_at: '2026-10-10 09:00:00', recorded_by_name: 'Besnik', received_qty: null, received_at: null, received_by_name: null, ...o,
})

describe('Returns screen', () => {
  test('the warehouse counts what came back; refused goods go back to stock, damaged are written off', async () => {
    const reload = vi.fn()
    mzApp.current = { live: true, reload } as never
    const list = vi.spyOn(api, 'returns').mockResolvedValueOnce([ret({}), ret({ id: 'r2', reason: 'damaged', restock: false, qty: 1, name: 'Raki' })]).mockResolvedValue([])
    const receive = vi.spyOn(api, 'receiveReturn').mockResolvedValue({ ok: true })
    render(<ReturnsScreen canCheck />)
    expect(await screen.findByText('3 × Birra Peja')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Write off' })).toBeTruthy()
    const count = screen.getByLabelText('Counted: Birra Peja')
    fireEvent.change(count, { target: { value: '4' } })
    expect((screen.getByRole('button', { name: 'Back to stock' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(count, { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Back to stock' }))
    await waitFor(() => expect(receive).toHaveBeenCalledWith('r1', 2))
    await waitFor(() => expect(screen.getByText('Nothing to check')).toBeTruthy())
    expect(list).toHaveBeenCalledWith({ open: true })
    expect(reload).toHaveBeenCalled()
  })
  test('the report sums the month: lost, missing, and every return with its credit note', async () => {
    vi.spyOn(api, 'returns').mockResolvedValue([
      ret({ received_qty: 2, received_at: '2026-10-10 18:00:00' }),
      ret({ id: 'r2', reason: 'expired', restock: false, qty: 1, value: 9.5, name: 'Raki' }),
    ])
    render(<ReturnsScreen canCheck={false} />)
    expect(screen.queryByRole('button', { name: 'To check' })).toBeNull()
    expect((await screen.findAllByText('CN-2026-00007')).length).toBe(2)
    expect(screen.getByText('1 missing')).toBeTruthy()
    expect(screen.getByText('Lost').parentElement!.textContent).toContain('10')        // the expired Raki, rounded
    expect(screen.getByText('Missing').parentElement!.textContent).toContain('1')
  })
})
