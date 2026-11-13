// @vitest-environment jsdom
// cash.test.tsx — drivers' door cash as people use it: the driver's day and
// Hand over, Finance's count with a shortfall, a manager who can only look,
// and the shop statement dialog.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { CashDay, Statement } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { localDay } from '../format.ts'
import { DriverCash, MyCash } from './cash.tsx'
import { StatementDialog } from './statement.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const dayRow = (o: Partial<CashDay>): CashDay => ({
  driverId: 'd1', driverName: 'Valon Berisha', day: '2026-10-10', total: 197.4, declared: null, declaredAt: null,
  expected: null, counted: null, difference: null, note: null, confirmedAt: null, confirmedBy: null, late: 0, ...o,
})

describe('My cash (driver)', () => {
  test('lists the day\'s cash and hands it over', async () => {
    const payments = [{ id: 'p1', order_code: 'ORD-30154', business_name: 'Market Ylli', amount: 45, at: '2026-10-10 09:12:00' }, { id: 'p2', order_code: 'ORD-30155', business_name: 'Kafe Diamond', amount: 32.4, at: '2026-10-10 10:40:00' }]
    vi.spyOn(api, 'myCash').mockResolvedValueOnce({ day: '2026-10-10', payments, total: 77.4, handover: dayRow({ total: 77.4 }) })
      .mockResolvedValue({ day: '2026-10-10', payments, total: 77.4, handover: dayRow({ total: 77.4, declared: 77.4, declaredAt: '2026-10-10 17:00:00' }) })
    const hand = vi.spyOn(api, 'handOverCash').mockResolvedValue(dayRow({}))
    render(<MyCash />)
    expect(await screen.findByText('Market Ylli')).toBeTruthy()
    expect(screen.getByText('Total to hand over').closest('.sp-row')!.textContent).toMatch(/77[.,]40/)
    fireEvent.click(screen.getByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(hand).toHaveBeenCalled())
    expect(await screen.findByRole('button', { name: 'Hand over again' })).toBeTruthy()
  })
  test('once counted, the driver sees the count instead of the button', async () => {
    vi.spyOn(api, 'myCash').mockResolvedValue({ day: '2026-10-10', payments: [{ id: 'p1', order_code: 'ORD-1', business_name: 'Market Ylli', amount: 20, at: '2026-10-10 09:00:00' }], total: 20,
      handover: dayRow({ total: 20, expected: 20, counted: 18, difference: -2, confirmedAt: '2026-10-10 18:00:00', confirmedBy: 'Drita' }) })
    render(<MyCash />)
    expect(await screen.findByText(/Counted by Drita/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hand over' })).toBeNull()
  })
})

describe('Driver cash (Finance)', () => {
  test('counts a driver\'s day with a comma decimal and a note; a shortfall shows', async () => {
    mzApp.current = { live: true, reload: vi.fn() } as never
    vi.spyOn(api, 'driverCash').mockResolvedValueOnce([dayRow({ declared: 197.4, declaredAt: '2026-10-10 17:00:00' })])
      .mockResolvedValue([dayRow({ expected: 197.4, counted: 195, difference: -2.4, confirmedAt: '2026-10-10 18:00:00', confirmedBy: 'Drita' })])
    const confirm = vi.spyOn(api, 'confirmCash').mockResolvedValue(dayRow({}))
    render(<DriverCash canConfirm />)
    expect(await screen.findByText('Handed over')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Counted: Valon Berisha'), { target: { value: '195,00' } })
    fireEvent.change(screen.getByLabelText('Note: Valon Berisha'), { target: { value: 'coins' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('d1', '2026-10-10', 195, 'coins'))
    expect((await screen.findAllByText(/2[.,]40 short/)).length).toBeGreaterThan(0)
  })
  test('the month view asks for the month; without fin.payment there is no Confirm', async () => {
    const list = vi.spyOn(api, 'driverCash').mockResolvedValue([dayRow({})])
    render(<DriverCash canConfirm={false} />)
    await screen.findByText('Valon Berisha')
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ month: expect.stringMatching(/^\d{4}-\d{2}$/) }))
  })
})

describe('Account statement dialog', () => {
  test('loads the period and shows every line with its balance', async () => {
    const st: Statement = {
      business: { id: 'b1', name: 'Market Liria', address: null, city: null, nui: null, paymentTermsDays: 30 },
      from: '2026-01-01', to: '2026-10-10', opening: 0, closing: 294.4, asOf: '2026-10-10', totals: { debit: 312.4, credit: 18 },
      lines: [{ date: '2026-09-12', kind: 'invoice', code: 'INV-2026-00041', ref: null, method: null, debit: 312.4, credit: 0, balance: 312.4 },
        { date: '2026-09-12', kind: 'credit_note', code: 'CN-2026-00003', ref: 'INV-2026-00041', method: null, debit: 0, credit: 18, balance: 294.4 }],
      aging: { notDue: 294.4, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 },
    }
    const load = vi.spyOn(api, 'statement').mockResolvedValue(st)
    render(<StatementDialog biz={{ id: 'b1', name: 'Market Liria' }} supplier="Dardania" email="liria@example.com" onClose={() => {}} />)
    expect((await screen.findAllByText('Credit note for INV-2026-00041')).length).toBe(2)   // phone card + wide table
    // Up to today where the shop is (not the UTC date, a day behind just after midnight).
    expect(load).toHaveBeenCalledWith('b1', `${new Date().getFullYear()}-01-01`, localDay())
    expect(screen.getByText('Closing balance').parentElement!.textContent).toMatch(/294[.,]40/)
    expect(screen.getByRole('link', { name: 'Email' }).getAttribute('href')).toMatch(/^mailto:liria%40example\.com\?subject=/)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-09-01' } })
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('b1', '2026-09-01', expect.any(String)))
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-09-30' } })
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('b1', '2026-09-01', '2026-09-30'))
  })
})

describe('cash: another day, and refusals', () => {
  test('the driver picks another day; a handover the server refuses is said in words', async () => {
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    const days = vi.spyOn(api, 'myCash').mockResolvedValue({ day: '2026-10-10', payments: [{ id: 'p1', order_code: 'ORD-1', business_name: 'Market Ylli', amount: 20, at: '2026-10-10 09:00:00' }], total: 20, handover: dayRow({ total: 20 }) })
    vi.spyOn(api, 'handOverCash').mockRejectedValue(new ApiError(422, 'ALREADY_COUNTED', 'Finance has already counted this day'))
    render(<MyCash />)
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(said).toEqual(['Finance has already counted this day']))
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-10-09' } })
    await waitFor(() => expect(days).toHaveBeenLastCalledWith('2026-10-09'))
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '' } })      // cleared: back to today
    await waitFor(() => expect(days).toHaveBeenLastCalledWith(localDay()))
    off()
  })

  test('Finance: back from the month to a day, another day, and a count refused', async () => {
    mzApp.current = { live: true, reload: vi.fn() } as never
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    const list = vi.spyOn(api, 'driverCash').mockResolvedValue([dayRow({ declared: 197.4, declaredAt: '2026-10-10 17:00:00' })])
    vi.spyOn(api, 'confirmCash').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'missing permission fin.payment'))
    render(<DriverCash canConfirm />)
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(said).toEqual(['missing permission fin.payment']))
    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    fireEvent.click(screen.getByRole('button', { name: 'Day' }))
    fireEvent.change(await screen.findByLabelText('Day'), { target: { value: '2026-10-09' } })
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ day: '2026-10-09' }))
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '' } })
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ day: localDay() }))
    off()
  })
})
