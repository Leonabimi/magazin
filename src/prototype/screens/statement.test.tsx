// @vitest-environment jsdom
// statement.test.tsx — the account statement dialog beyond the usual period: dates
// the wrong way round load nothing; a statement that won't load says why; an empty
// period says so; credit used shows its amount; a print that fails says why; and
// Email is offered only with an address to send to.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import type { Statement } from '../../api.ts'
import { registerToast } from '../runtime.ts'

const printHtml = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../invoice-print.ts', async (orig) => ({ ...(await orig<object>()), printHtml }))
const { StatementDialog } = await import('./statement.tsx')

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const st = (lines: Statement['lines']): Statement => ({
  business: { id: 'b1', name: 'Market Liria', address: null, city: null, nui: null, paymentTermsDays: 30 },
  from: '2026-01-01', to: '2026-10-10', opening: 0, closing: 0, asOf: '2026-10-10', totals: { debit: 0, credit: 0 }, lines,
  aging: { notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 },
})

describe('the account statement', () => {
  test('an empty period says so; dates the wrong way round load nothing; no email address, no Email', async () => {
    const load = vi.spyOn(api, 'statement').mockResolvedValue(st([]))
    render(<StatementDialog biz={{ id: 'b1', name: 'Market Liria' }} supplier="Dardania" onClose={() => {}} />)
    expect((await screen.findAllByText('Nothing in this period.')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'Email' })).toBeNull()
    const calls = load.mock.calls.length
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-01' } })
    await new Promise((r) => setTimeout(r, 20))
    expect(load.mock.calls.length).toBe(calls)
  })

  test("a statement that won't load says why; credit used shows its amount; a print that fails says why", async () => {
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    const load = vi.spyOn(api, 'statement').mockRejectedValueOnce(new Error('only fin.view may read statements'))
    render(<StatementDialog biz={{ id: 'b1', name: 'Market Liria' }} supplier="Dardania" email="liria@shop.test" onClose={() => {}} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('only fin.view may read statements')
    load.mockResolvedValue(st([{ date: '2026-09-12', kind: 'credit_applied', code: null, ref: 'INV-2026-00041', method: null, debit: 0, credit: 0, balance: 0, amount: 20 }]))
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-01' } })
    expect((await screen.findAllByText('€20.00')).length).toBeGreaterThan(0)
    printHtml.mockRejectedValueOnce(new Error('No printer'))
    fireEvent.click(screen.getByRole('button', { name: /Print/ }))
    await waitFor(() => expect(said).toEqual(['No printer']))
    off()
  })
})
