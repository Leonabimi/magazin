// @vitest-environment jsdom
// terms-gate.test.tsx — the Owner can't continue until they tick "I accept",
// the acceptance is sent with the version shown, and the legal links point at
// the server's public pages.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TermsGate } from './terms-gate.tsx'
import { LegalLinks } from './shared.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('terms gate', () => {
  test('accept stays off until ticked; then sends the version and hands back the result', async () => {
    const sent: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
      sent.push(JSON.parse(init?.body || '{}'))
      return { ok: true, status: 200, text: async () => JSON.stringify({ version: '2026-10-20', accepted: true, acceptedAt: '2026-10-20 10:00:00' }) }
    }))
    const onAccepted = vi.fn()
    render(<TermsGate version="2026-10-20" company="Dardania Pije" onAccepted={onAccepted} />)
    const accept = screen.getByRole('button', { name: /Accept and continue/ }) as HTMLButtonElement
    expect(accept.disabled).toBe(true)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()

    fireEvent.click(screen.getByRole('checkbox'))
    expect(accept.disabled).toBe(false)
    fireEvent.click(accept)
    await waitFor(() => expect(onAccepted).toHaveBeenCalledWith(expect.objectContaining({ accepted: true })))
    expect(sent).toEqual([{ version: '2026-10-20' }])
  })

  test('a refusal is shown and nothing is accepted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { code: 'BAD_REQUEST', message: 'these terms have changed: reload and read the new version' } }) })))
    const onAccepted = vi.fn()
    render(<TermsGate version="2000-01-01" company="X" onAccepted={onAccepted} />)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Accept and continue/ }))
    expect(await screen.findByText(/these terms have changed/)).toBeTruthy()
    expect(onAccepted).not.toHaveBeenCalled()
  })

  test('the links open the server pages in a new tab', () => {
    render(<LegalLinks />)
    const privacy = screen.getByRole('link', { name: 'Privacy policy' }) as HTMLAnchorElement
    expect(privacy.getAttribute('href')).toMatch(/\/privacy$/)
    expect(privacy.target).toBe('_blank')
    expect((screen.getByRole('link', { name: 'Terms of service' }) as HTMLAnchorElement).getAttribute('href')).toMatch(/\/terms$/)
  })
})
