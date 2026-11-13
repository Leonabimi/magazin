// @vitest-environment jsdom
// set-password.test.tsx — links from emails: "Forgot password?" on the sign-in
// screen, and the screen a reset or invite link opens (?link=…).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SetPasswordScreen } from './set-password.tsx'
import { ForgotByEmail } from './login.tsx'
import { linkFromUrl } from '../session.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

type Reply = { status?: number; body: unknown }
/** fetch that answers by "METHOD path" (path without the API base). */
function server(routes: Record<string, Reply | ((body: unknown) => Reply)>) {
  const fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace(/^.*?(\/(auth|me|businesses)[^?]*).*$/, '$1')
    const key = `${init?.method || 'GET'} ${path}`
    const r = routes[key]
    const reply = typeof r === 'function' ? r(init?.body ? JSON.parse(init.body) : undefined) : r
    if (!reply) return { ok: false, status: 404, text: async () => JSON.stringify({ error: { code: 'NOT_FOUND' } }) }
    const status = reply.status ?? 200
    return { ok: status < 400, status, text: async () => JSON.stringify(reply.body) }
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const ME = { user: { name: 'Besa Gashi', email: 'besa@example.com' }, workspace: { name: 'Dardania Pije' }, memberType: 'employee', role: 'driver', permissions: [] }

describe('the link in the address', () => {
  test('?link=… is read from the address', () => {
    expect(linkFromUrl('?link=abc123')).toBe('abc123')
    expect(linkFromUrl('?x=1')).toBeNull()
  })
})

describe('invite link', () => {
  test('welcomes them, checks the two passwords match, then signs in', async () => {
    const fetch = server({
      'GET /auth/link/tok-invite-123456789012': { body: { purpose: 'invite', name: 'Besa Gashi', email: 'besa@example.com', workspace: 'Dardania Pije' } },
      'POST /auth/link/tok-invite-123456789012': { body: { token: 'jwt-1' } },
      'GET /me': { body: ME },
    })
    const onDone = vi.fn()
    render(<SetPasswordScreen token="tok-invite-123456789012" onDone={onDone} onCancel={() => {}} />)
    expect(await screen.findByText('Welcome, Besa Gashi')).toBeTruthy()
    expect(screen.getByText(/You were added to Dardania Pije/)).toBeTruthy()

    const [pw, pw2] = screen.getAllByDisplayValue('').filter(el => (el as HTMLInputElement).type === 'password')
    fireEvent.change(pw, { target: { value: 'driver-pass-1' } })
    fireEvent.change(pw2, { target: { value: 'driver-pass-2' } })
    fireEvent.click(screen.getByRole('button', { name: /Save and sign in/ }))
    expect(await screen.findByText('The two passwords are not the same.')).toBeTruthy()
    expect(fetch.mock.calls.some(c => (c[1] as { method?: string })?.method === 'POST')).toBe(false)

    fireEvent.change(pw2, { target: { value: 'driver-pass-1' } })
    fireEvent.click(screen.getByRole('button', { name: /Save and sign in/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(onDone.mock.calls[0][0]).toMatchObject({ type: 'staff', live: true, email: 'besa@example.com' })
    expect(localStorage.getItem('mz_token')).toBe('jwt-1')
  })
})

describe('saving the password refused', () => {
  test('too many tries, another refusal, and a link used up meanwhile each say what to do', async () => {
    let n = 0
    const replies = [
      { status: 429, body: { error: { code: 'TOO_MANY_ATTEMPTS', message: 'x' } } },
      { status: 500, body: { error: { code: 'INTERNAL', message: 'internal server error' } } },
      { status: 422, body: { error: { code: 'LINK_INVALID', message: 'used' } } },
    ]
    server({
      'GET /auth/link/tok-invite-123456789012': { body: { purpose: 'invite', name: 'Besa Gashi', email: 'besa@example.com', workspace: 'Dardania Pije' } },
      'POST /auth/link/tok-invite-123456789012': () => replies[n++],
    })
    render(<SetPasswordScreen token="tok-invite-123456789012" onDone={() => {}} onCancel={() => {}} />)
    await screen.findByText('Welcome, Besa Gashi')
    const [pw, pw2] = screen.getAllByDisplayValue('').filter(el => (el as HTMLInputElement).type === 'password')
    fireEvent.change(pw, { target: { value: 'driver-pass-1' } })
    fireEvent.change(pw2, { target: { value: 'driver-pass-1' } })
    const save = () => fireEvent.click(screen.getByRole('button', { name: /Save and sign in/ }))
    save()
    expect(await screen.findByText('Too many attempts. Try again in a few minutes.')).toBeTruthy()
    save()
    expect(await screen.findByText('Could not save the password. Try again.')).toBeTruthy()
    save()
    expect(await screen.findByText('This link no longer works')).toBeTruthy()
  })
})

describe('reset link', () => {
  test('an expired or used link says so and offers sign-in', async () => {
    server({ 'GET /auth/link/tok-old-1234567890123456': { status: 422, body: { error: { code: 'LINK_INVALID', message: 'expired' } } } })
    const onCancel = vi.fn()
    render(<SetPasswordScreen token="tok-old-1234567890123456" onDone={() => {}} onCancel={onCancel} />)
    expect(await screen.findByText('This link no longer works')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Go to sign in/ }))
    expect(onCancel).toHaveBeenCalled()
  })

  test('asks for a new password for that email', async () => {
    server({ 'GET /auth/link/tok-reset-12345678901234': { body: { purpose: 'reset', name: 'Arben', email: 'arben@example.com', workspace: null } } })
    render(<SetPasswordScreen token="tok-reset-12345678901234" onDone={() => {}} onCancel={() => {}} />)
    expect(await screen.findByText('Set a new password')).toBeTruthy()
    expect(screen.getByText(/Choose a new password for arben@example.com/)).toBeTruthy()
  })
})

describe('forgot password', () => {
  test('sends the link and says to check the email', async () => {
    const sent: unknown[] = []
    server({ 'POST /auth/forgot': (body) => { sent.push(body); return { body: { ok: true } } } })
    render(<ForgotByEmail email="arben@example.com" />)
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    expect(await screen.findByText('Check your email')).toBeTruthy()
    expect(sent).toEqual([{ email: 'arben@example.com' }])
  })

  test('too many tries says to wait', async () => {
    server({ 'POST /auth/forgot': { status: 429, body: { error: { code: 'TOO_MANY_ATTEMPTS', message: 'x' } } } })
    render(<ForgotByEmail email="arben@example.com" />)
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    expect(await screen.findByText('Too many attempts. Try again in a few minutes.')).toBeTruthy()
  })
})
