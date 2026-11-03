// @vitest-environment jsdom
// login.test.tsx — the server address on the sign-in screen (phone and
// desktop apps): https anywhere, plain http only for a server on this
// computer or the local network, refused before anything is sent; a
// production server that can't be reached is said so, with the address to check.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ForgotByEmail, ServerSetting } from './login.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); localStorage.clear() })

function connect(address: string) {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ name: 'magazin-api' }) }))
  vi.stubGlobal('fetch', fetch)
  render(<ServerSetting open setOpen={() => {}} />)
  fireEvent.change(screen.getByPlaceholderText('magazin.yourcompany.com'), { target: { value: address } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  return fetch
}

describe('server address', () => {
  test('plain http to a public server is refused, and nothing is sent', async () => {
    const fetch = connect('http://magazin.example.com')
    expect(await screen.findByText(/Use an https:\/\/ address/)).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
    expect(localStorage.getItem('mz_server')).toBeNull()
  })
  test('something that is not an address says so', async () => {
    const fetch = connect('ftp://files.example.com')
    expect(await screen.findByText('That is not a server address.')).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
  })
  test('a server on the local network is tried over http and remembered', async () => {
    const fetch = connect('192.168.1.20:3001')
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(fetch.mock.calls[0][0]).toBe('http://192.168.1.20:3001/health')
    expect(localStorage.getItem('mz_server')).toBe('http://192.168.1.20:3001')
  })
  test('a public server is tried over https', async () => {
    const fetch = connect('magazin.example.com')
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(fetch.mock.calls[0][0]).toBe('https://magazin.example.com/health')
  })
})

describe('the server row', () => {
  test('closed, it names the server and offers Change', () => {
    const setOpen = vi.fn()
    render(<ServerSetting open={false} setOpen={setOpen} />)
    expect(document.querySelector('.login-server')!.textContent).toMatch(/^Server: \S+Change$/)
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(setOpen).toHaveBeenCalledWith(true)
  })
})

describe('a production server that can not be reached', () => {
  test('signing in says so and opens the server address; with no connection at all it says that', async () => {
    vi.stubEnv('VITE_DEMO', '0')
    vi.resetModules()
    const { LoginScreen } = await import('./login.tsx')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    render(<LoginScreen onLogin={() => {}} onDemo={() => {}} />)
    fireEvent.click(document.querySelectorAll('.portal-card')[1])              // Staff
    fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: 'arta@dardania.test' } })
    fireEvent.change(document.querySelector('input[type=password]')!, { target: { value: 'secret-123' } })
    fireEvent.click(screen.getByRole('button', { name: /Enter your workspace/ }))
    expect(await screen.findByText("Can't reach the Magazin server. Check your connection or the server address.")).toBeTruthy()
    expect(screen.getByPlaceholderText('magazin.yourcompany.com')).toBeTruthy()
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      fireEvent.click(screen.getByRole('button', { name: /Enter your workspace/ }))
      expect(await screen.findByText("You're offline. Connect to the internet and try again.")).toBeTruthy()
    } finally { delete (navigator as unknown as Record<string, unknown>).onLine }
  })
})

describe('forgot password', () => {
  test('Enter in the email box sends the link (and only with an email in it)', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"ok":true}' }))
    vi.stubGlobal('fetch', fetch)
    render(<ForgotByEmail email="" />)
    const box = screen.getByLabelText('Email')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(fetch).not.toHaveBeenCalled()
    fireEvent.change(box, { target: { value: 'arben@example.com' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(await screen.findByText('Check your email')).toBeTruthy()
  })
})
