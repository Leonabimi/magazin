// @vitest-environment jsdom
// login.test.tsx — the server address on the sign-in screen (phone and
// desktop apps): https anywhere, plain http only for a server on this
// computer or the local network, refused before anything is sent.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ServerSetting } from './login.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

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
