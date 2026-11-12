// @vitest-environment jsdom
// subscription.test.tsx — what the Owner sees about the Magazin subscription
// (Settings and the banner, with its staff logins), and the operator's Clients tab:
// plan buttons with their staff limit, Mark paid.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SubscriptionPanel } from './subscription.tsx'
import { PlatformScreen } from './platform.tsx'
import { SubscriptionBanner } from '../app-chrome.tsx'
import { subscriptionInvoiceHtml } from '../invoice-print.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const PAY_TO = { name: 'Magazin sh.p.k.', address: 'Prishtinë', nui: '811111111', email: 'billing@magazin.test', bank: 'Banka Test', iban: 'XK051212012345678906', vatRate: 0 }
const INV = {
  id: 'i1', number: 'MZ-2026-0007', workspace_id: 'w1', buyer: { name: 'Dardania Pije', address: 'Prishtinë', nui: '810000000', email: 'pronari@dardania-demo.com' },
  period_from: '2026-11-01', period_to: '2026-11-30', amount: 49, vat_rate: 0, issued_on: '2026-10-25', due_on: '2026-11-01',
  status: 'open' as const, paid_on: null, void_reason: null,
}
type Route = (url: string, init?: { method?: string; body?: string }) => unknown
const serve = (route: Route) => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
  const body = route(url, init)
  return { ok: true, status: 200, text: async () => JSON.stringify(body) }
}))

describe('the Owner', () => {
  test('sees the invoice to pay, with the IBAN and when it would become read-only', async () => {
    serve(() => ({ subscription: { state: 'due_soon', dueOn: '2026-11-01', lockOn: '2026-11-16', price: 49, trialEndsOn: '2026-10-31', paidUntil: null, coveredUntil: '2026-10-31', openInvoice: INV, payTo: PAY_TO }, invoices: [INV] }))
    render(<SubscriptionPanel />)
    expect(await screen.findByText(/Invoice MZ-2026-0007/)).toBeTruthy()
    expect(screen.getByText('Due soon')).toBeTruthy()
    expect(screen.getByText(/IBAN XK05 1212 0123 4567 8906/)).toBeTruthy()
    expect(screen.getByText(/becomes read-only until it is paid/)).toBeTruthy()
    // Its last trial week: still "free trial", not "paid".
    expect(screen.getByText(/free trial until/)).toBeTruthy()
  })

  test('sees how many staff logins the plan allows', async () => {
    serve(() => ({ subscription: { state: 'active', dueOn: '2026-12-01', lockOn: '2026-12-16', price: 49, trialEndsOn: null, paidUntil: '2026-11-30', coveredUntil: '2026-11-30', openInvoice: null, payTo: PAY_TO, staff: 7, staffLimit: 10 }, invoices: [] }))
    render(<SubscriptionPanel />)
    expect(await screen.findByText('7 of 10 staff logins')).toBeTruthy()
  })

  test('the banner: a reminder before it is due, a warning when read-only, nothing while paid', () => {
    const { rerender } = render(<SubscriptionBanner owner billing={{ state: 'due_soon', dueOn: '2026-11-01', lockOn: '2026-11-16', invoice: { number: 'MZ-2026-0007', amount: 49, dueOn: '2026-11-01' } }} />)
    expect(screen.getByRole('status').textContent).toContain('MZ-2026-0007')
    rerender(<SubscriptionBanner owner={false} billing={{ state: 'locked', dueOn: '2026-11-01', lockOn: '2026-11-16' }} />)
    expect(screen.getByRole('alert').textContent).toContain('Ask the owner')
    rerender(<SubscriptionBanner owner={false} billing={{ state: 'due_soon', dueOn: '2026-11-01', lockOn: '2026-11-16' }} />)
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<SubscriptionBanner owner billing={null} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('the printed invoice names both companies, the period and how to pay, and escapes names', () => {
    const html = subscriptionInvoiceHtml({ ...INV, buyer: { ...INV.buyer, name: '<b>Dardania</b>' } }, PAY_TO)
    expect(html).toContain('MZ-2026-0007')
    expect(html).toContain('Magazin sh.p.k.')
    expect(html).toContain('&lt;b&gt;Dardania&lt;/b&gt;')
    expect(html).toContain('XK05 1212 0123 4567 8906')
    expect(html).toMatch(/Magazin subscription, one month/)
  })
})

describe('Platform → Clients', () => {
  test('lists each company with its state and marks an open invoice paid', async () => {
    const calls: string[] = []
    let paid = false
    serve((url, init) => {
      calls.push(`${init?.method || 'GET'} ${url.replace(/^.*?\/ops/, '/ops')}`)
      if (url.includes('/paid')) { paid = true; return { ok: true } }
      return {
        payTo: PAY_TO,
        clients: [{
          id: 'w1', name: 'Dardania Pije', created_at: '2026-09-01 10:00:00', plan_price: 49, trial_ends_on: '2026-10-31', paid_until: paid ? '2026-11-30' : null, billing_note: null,
          owner_email: 'pronari@dardania-demo.com', owner_name: 'Agron', staff: 5, shops: 6, orders30: 40, last_order: null,
          state: paid ? 'active' : 'overdue', dueOn: '2026-11-01', lockOn: '2026-11-16', coveredUntil: paid ? '2026-11-30' : '2026-10-31', openInvoice: paid ? null : INV,
        }],
      }
    })
    render(<PlatformScreen />)
    expect(await screen.findByText('Dardania Pije')).toBeTruthy()
    expect(screen.getByText('Overdue')).toBeTruthy()
    expect(screen.getByText(/5 staff · 6 shops · 40 orders in 30 days/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Mark paid/ }))
    await waitFor(() => expect(screen.getByText('Paid')).toBeTruthy())
    expect(calls).toContain('POST /ops/invoices/i1/paid')
  })

  test('a plan button fills the price and the staff limit, and Save sends both', async () => {
    const sent: unknown[] = []
    serve((url, init) => {
      if (init?.method === 'PATCH') { sent.push(JSON.parse(init.body!)); return { subscription: null } }
      return {
        payTo: PAY_TO,
        clients: [{
          id: 'w1', name: 'Dardania Pije', created_at: '2026-09-01 10:00:00', plan_price: 0, trial_ends_on: null, paid_until: null, staff_limit: 10, billing_note: null,
          owner_email: 'pronari@dardania-demo.com', owner_name: 'Agron', staff: 12, shops: 6, orders30: 40, last_order: null,
          state: 'free', dueOn: null, lockOn: null, coveredUntil: null, openInvoice: null,
        }],
      }
    })
    render(<PlatformScreen />)
    // Over the limit shows as it is: nobody was switched off.
    expect(await screen.findByText(/12 of 10 staff · 6 shops/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Plan$/ }))
    fireEvent.click(screen.getByRole('button', { name: /Biznes/ }))
    expect((screen.getByLabelText('Staff logins allowed') as HTMLInputElement).value).toBe('30')
    expect(screen.getByRole('button', { name: /Biznes/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ price: 99, staffLimit: 30 })
    // Pro has no limit.
    fireEvent.click(await screen.findByRole('button', { name: /^Plan$/ }))
    fireEvent.click(screen.getByRole('button', { name: /Pro/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]).toMatchObject({ price: 199, staffLimit: null })
  })
})
