// @vitest-environment jsdom
// print-and-audit.test.tsx — the Owner prints Magazin's own invoice from
// Subscription (in the phone app it goes to the system print dialog, with the
// invoice number as the file name), and the audit log closed before it has
// loaded doesn't try to show what arrives afterwards. A CSV quotes commas and
// quotes, defuses what a spreadsheet would run, and on a phone goes to the share sheet.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp } from '../runtime.ts'

const native = vi.hoisted(() => ({ printHtml: vi.fn(async () => {}), share: vi.fn(async () => {}) }))
vi.mock('@capacitor/core', async (orig) => ({ ...(await orig<object>()), registerPlugin: () => native }))
const { SubscriptionPanel } = await import('./subscription.tsx')
const { AuditLogScreen } = await import('./audit.tsx')
const { downloadCsv } = await import('../invoice-print.ts')

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); mzApp.current = null; delete window.Capacitor })

const PAY_TO = { name: 'Magazin sh.p.k.', address: 'Prishtinë', nui: '811111111', email: 'billing@magazin.test', bank: 'Banka Test', iban: 'XK051212012345678906', vatRate: 0 }
const INV = {
  id: 'i1', number: 'MZ-2026-0007', workspace_id: 'w1', buyer: { name: 'Dardania Pije', address: 'Prishtinë', nui: '810000000', email: 'pronari@dardania-demo.com' },
  period_from: '2026-11-01', period_to: '2026-11-30', amount: 49, vat_rate: 0, issued_on: '2026-10-25', due_on: '2026-11-01',
  status: 'open' as const, paid_on: null, void_reason: null,
}

describe('printing a Magazin invoice', () => {
  test('in the phone app: the system print dialog, named after the invoice', async () => {
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify({
      subscription: { state: 'due_soon', dueOn: '2026-11-01', lockOn: '2026-11-16', price: 49, trialEndsOn: '2026-10-31', paidUntil: null, coveredUntil: '2026-10-31', openInvoice: INV, payTo: PAY_TO }, invoices: [INV],
    }) })))
    render(<SubscriptionPanel />)
    fireEvent.click(await screen.findByRole('button', { name: /Print or save as PDF/ }))
    await vi.waitFor(() => expect(native.printHtml).toHaveBeenCalledTimes(1))
    const [{ html, name }] = native.printHtml.mock.calls[0] as unknown as [{ html: string; name: string }]
    expect(name).toBe('Invoice MZ-2026-0007')
    expect(html).toContain('MZ-2026-0007')
    expect(html).toContain('Dardania Pije')
  })
})

describe('the audit log', () => {
  test('closed before the log arrives: nothing is set on a screen that is gone', async () => {
    mzApp.current = { live: true, reload: async () => {}, user: { type: 'owner' } } as never
    let arrive: (rows: unknown[]) => void = () => {}
    vi.spyOn(api, 'activity').mockReturnValue(new Promise((r) => { arrive = r }) as never)
    const errors = vi.spyOn(console, 'error')
    const { unmount } = render(<AuditLogScreen />)
    unmount()
    arrive([{ id: 'a1', at: '2026-11-02 09:00:00', kind: 'order.approved', severity: 'info', message: 'Order ORD-1 approved', actor_name: 'Arta' }])
    await new Promise((r) => setTimeout(r, 0))
    expect(errors).not.toHaveBeenCalled()
  })
})

describe('CSV files', () => {
  test('commas and quotes are quoted; a cell a spreadsheet would run as a formula is defused; on a phone it is shared', async () => {
    let blob: Blob | null = null
    Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x' }, revokeObjectURL: () => {} })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    downloadCsv('test.csv', [['Name', 'Note', 'Total'], ['Market, Liria', 'said "hi"', 12.5], ['=1+1', '-x', null], ['-5', '@me', undefined]])
    expect(click).toHaveBeenCalled()
    const text = (await blob!.text()).replace(/^\uFEFF/, '')
    expect(text.split('\r\n')).toEqual(['Name,Note,Total', '"Market, Liria","said ""hi""",12.5', "'=1+1,'-x,", "-5,'@me,"])
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }
    downloadCsv('phone.csv', [['a', 'b']])
    expect(native.share).toHaveBeenCalledWith({ name: 'phone.csv', mime: 'text/csv', text: '\uFEFFa,b' })
  })
})
