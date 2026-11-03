// @vitest-environment jsdom
// platform.test.tsx — the operator's Platform (it opens on Clients): the error list: open errors with their count
// and company, "Mark fixed", and "All" shows the fixed ones too. On Clients, an
// invoice voided from the plan form; refusals (mark fixed, mark paid, a plan, a void) said in words.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PlatformScreen } from './platform.tsx'
import { registerToast } from '../runtime.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ERR = {
  id: 'e1', source: 'server', message: 'database exploded', stack: 'Error: database exploded\n    at f (x.ts:1:1)', path: 'GET /orders',
  workspace_name: 'Dardania Pije', user_email: 'pronari@dardania-demo.com', user_agent: 'Firefox', version: null,
  count: 3, first_at: '2026-10-20 08:00:00', last_at: '2026-10-20 09:15:00', resolved_at: null,
}

describe('Platform → Errors', () => {
  test('lists open errors and marks one fixed', async () => {
    const calls: string[] = []
    let resolved = false
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string }) => {
      calls.push(`${init?.method || 'GET'} ${url.replace(/^.*?\/ops/, '/ops')}`)
      if (url.includes('/ops/clients')) return { ok: true, status: 200, text: async () => JSON.stringify({ clients: [], payTo: {} }) }
      if (url.includes('/resolve')) { resolved = true; return { ok: true, status: 200, text: async () => '{"ok":true}' } }
      const all = url.includes('all=1')
      const rows = resolved ? (all ? [{ ...ERR, resolved_at: '2026-10-20 10:00:00' }] : []) : [ERR]
      return { ok: true, status: 200, text: async () => JSON.stringify({ errors: rows }) }
    }))
    render(<PlatformScreen />)
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }))
    expect(await screen.findByText('database exploded')).toBeTruthy()
    expect(screen.getByText(/3 times/)).toBeTruthy()
    expect(screen.getByText(/Dardania Pije/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Mark fixed/ }))
    expect(await screen.findByText('No errors')).toBeTruthy()
    expect(calls).toContain('POST /ops/errors/e1/resolve')

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    await waitFor(() => expect(screen.getByText('Fixed')).toBeTruthy())
  })

  test('says so when the list cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, text: async () => JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }) })))
    render(<PlatformScreen />)
    expect(await screen.findByText('not found')).toBeTruthy()
  })
})

describe('Platform: refusals and voiding', () => {
  const client = {
    id: 'w1', name: 'Dardania Pije', created_at: '2026-01-01', plan_price: 49, trial_ends_on: null, paid_until: '2026-10-31', billing_note: null,
    owner_email: 'pronari@dardania-demo.com', owner_name: 'Pronari', staff: 4, shops: 5, orders30: 120, last_order: '2026-11-01',
    state: 'due_soon', dueOn: '2026-11-10', lockOn: '2026-11-24', coveredUntil: '2026-10-31',
    openInvoice: { id: 'si1', number: 'MZ-2026-0042', amount: 49, dueOn: '2026-11-10', status: 'open', periodFrom: '2026-11-01', periodTo: '2026-11-30' },
  }
  /** A server that refuses every change once (with this message), then accepts. */
  function server(refusal: string) {
    const writes: string[] = []
    let refused = new Set<string>()
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const path = url.replace(/^.*?\/ops/, '/ops')
      const method = init?.method || 'GET'
      if (method === 'GET') {
        if (path.startsWith('/ops/clients')) return { ok: true, status: 200, text: async () => JSON.stringify({ clients: [client], payTo: {} }) }
        return { ok: true, status: 200, text: async () => JSON.stringify({ errors: [ERR] }) }
      }
      writes.push(`${method} ${path} ${init?.body || ''}`.trim())
      if (!refused.has(path)) { refused = new Set([...refused, path]); return { ok: false, status: 422, text: async () => JSON.stringify({ error: { code: 'REFUSED', message: refusal } }) } }
      return { ok: true, status: 200, text: async () => '{}' }
    }))
    return writes
  }
  const said: string[] = []
  const listen = () => { said.length = 0; return registerToast((m: string) => { said.push(m); return 1 }) }

  test('mark fixed, mark paid, a plan and a void refused are said; the void goes through on a second try', async () => {
    const off = listen()
    const writes = server('The server said no')
    render(<PlatformScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark paid' }))
    await waitFor(() => expect(said).toEqual(['The server said no']))
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(said).toHaveLength(2))
    const reason = screen.getByPlaceholderText('Reason')
    fireEvent.change(reason, { target: { value: 'sent twice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Void invoice' }))
    await waitFor(() => expect(said).toHaveLength(3))
    fireEvent.click(screen.getByRole('button', { name: 'Void invoice' }))
    await waitFor(() => expect(said.at(-1)).toBe('Invoice voided'))
    expect(writes).toContain('POST /ops/invoices/si1/void {"reason":"sent twice"}')
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }))
    fireEvent.click(await screen.findByRole('button', { name: /Mark fixed/ }))
    await waitFor(() => expect(said.at(-1)).toBe('The server said no'))
    off()
  })
})
