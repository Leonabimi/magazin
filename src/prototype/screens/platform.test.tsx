// @vitest-environment jsdom
// platform.test.tsx — the operator's Platform (it opens on Clients): the error list: open errors with their count
// and company, "Mark fixed", and "All" shows the fixed ones too.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PlatformScreen } from './platform.tsx'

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
