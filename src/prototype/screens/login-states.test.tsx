// @vitest-environment jsdom
// login-states.test.tsx — the sign-in screen in its other states: a server with
// sign-up closed (no "Create workspace"); each door's heading and "Forgot
// password?" help without email; a workspace created with name and company left
// out; too many attempts or a refusal with no reason; the offline demo signing
// in to someone it doesn't know; the phone app (server address open at start,
// the Android emulator's address tried, none answering, a saved server shown);
// and a reset link that can't be sent.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'

const platform = vi.hoisted(() => ({ app: false, os: 'web' }))
vi.mock('../../platform.ts', async (orig) => ({ ...(await orig<object>()), isApp: () => platform.app, nativePlatform: () => platform.os }))
const { ForgotByEmail, LoginScreen, ServerSetting } = await import('./login.tsx')

afterEach(() => { cleanup(); vi.restoreAllMocks(); platform.app = false; platform.os = 'web'; api.setServer(''); localStorage.clear() })
const health = (o: { signup?: boolean; mail?: boolean } = {}) => {
  vi.spyOn(api, 'signupOpen').mockResolvedValue(o.signup ?? true)
  vi.spyOn(api, 'mailOn').mockResolvedValue(o.mail ?? false)
}
const door = (n: 0 | 1 | 2) => fireEvent.click(document.querySelectorAll('.portal-card')[n])   // Owner, Staff, Client
const submit = () => fireEvent.submit(document.querySelector('form.login-form')!)

describe('the sign-in card', () => {
  test('sign-up closed: no Create workspace; each door has its heading and its forgot-password help', async () => {
    health({ signup: false })
    render(<LoginScreen onLogin={() => {}} />)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Create workspace' })).toBeNull())
    expect(document.querySelector('.login-tabs')!.textContent).toBe('Sign in')
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(screen.getByText(/npm run reset-password -- your@email/)).toBeTruthy()
    door(1)
    expect(document.querySelector('.login-tabs')!.textContent).toBe('Staff sign in')
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(screen.getByText(/Ask the workspace owner to reset it/)).toBeTruthy()
    door(2)
    expect(document.querySelector('.login-tabs')!.textContent).toBe('Client sign in')
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(screen.getByText(/Ask your supplier to reset it/)).toBeTruthy()
  })

  test('a workspace created with name and company left out gets the defaults', async () => {
    health()
    const signup = vi.spyOn(api, 'signup').mockResolvedValue({ user: { name: 'Owner' }, workspace: { name: 'My Distribution Co.' }, terms: {} } as never)
    const onLogin = vi.fn()
    render(<LoginScreen onLogin={onLogin} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create workspace' }))
    fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: 'arta@new.test' } })
    fireEvent.change(document.querySelector('input[type=password]')!, { target: { value: 'long-enough-1' } })
    submit()
    await waitFor(() => expect(onLogin).toHaveBeenCalled())
    expect(signup).toHaveBeenCalledWith('arta@new.test', 'long-enough-1', 'Owner', 'My Distribution Co.', false)
    expect(onLogin.mock.calls[0][0]).toMatchObject({ type: 'owner', company: 'My Distribution Co.' })
  })

  test('too many attempts, and a refusal with no reason', async () => {
    health()
    vi.spyOn(api, 'login').mockRejectedValueOnce(new ApiError(429, 'TOO_MANY_ATTEMPTS', 'slow down')).mockRejectedValueOnce(new Error(''))
    render(<LoginScreen onLogin={() => {}} />)
    submit()
    expect(await screen.findByText('Too many failed attempts. Try again in a few minutes.')).toBeTruthy()
    submit()
    expect(await screen.findByText('Sign-in failed.')).toBeTruthy()
  })
})

describe('the offline demo', () => {
  const unreachable = () => vi.spyOn(api, 'login').mockRejectedValue(new ApiError(0, 'NETWORK', 'cannot reach API'))

  test('staff and shops it does not know sign in as the first of the sample; the owner gets a name from the email', async () => {
    health(); unreachable()
    const onLogin = vi.fn()
    const employees = [{ id: 'e1', email: 'menaxheri@x.test', role: 'manager' }, { id: 'e2', email: 'shoferi@x.test', role: 'driver' }]
    const businesses = [{ id: 'b1', email: 'liria@x.test' }]
    render(<LoginScreen onLogin={onLogin} employees={employees} businesses={businesses} />)
    door(1)
    fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: 'nobody@x.test' } })
    submit()
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(1))
    expect(onLogin.mock.calls[0][0]).toMatchObject({ type: 'staff', emp: { id: 'e1' }, permissions: ['fin.view'] })
    fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: 'SHOFERI@x.test' } })
    submit()
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(2))
    expect(onLogin.mock.calls[1][0]).toMatchObject({ emp: { id: 'e2' }, permissions: [] })
    door(2)
    fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: 'nobody@x.test' } })
    submit()
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(3))
    expect(onLogin.mock.calls[2][0]).toMatchObject({ type: 'client', biz: { id: 'b1' } })
    door(0)
    fireEvent.change(document.querySelector('input[type=email]')!, { target: { value: 'arta.krasniqi@x.test' } })
    submit()
    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(4))
    expect(onLogin.mock.calls[3][0]).toMatchObject({ type: 'owner', name: 'Arta Krasniqi', company: 'My Distribution Co.' })
  })
})

describe('the phone app', () => {
  test('with no server set the address is asked for at once; on Android "localhost" is also tried as the emulator host; none answers', async () => {
    platform.app = true; platform.os = 'android'
    vi.stubEnv('VITE_API_URL', '/api')
    vi.resetModules()
    try {
      const { default: appApi } = await import('../../api.ts')
      const { LoginScreen: AppLogin } = await import('./login.tsx')
      vi.spyOn(appApi, 'signupOpen').mockResolvedValue(true)
      vi.spyOn(appApi, 'mailOn').mockResolvedValue(false)
      const ping = vi.spyOn(appApi, 'ping').mockResolvedValue(false)
      render(<AppLogin onLogin={() => {}} />)
      const box = screen.getByPlaceholderText('magazin.yourcompany.com')
      fireEvent.change(box, { target: { value: 'localhost/' } })
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
      expect(await screen.findByText('No Magazin server answered at that address.')).toBeTruthy()
      expect(ping.mock.calls.map((c) => c[0])).toEqual(['localhost', 'localhost:3001', '10.0.2.2', '10.0.2.2:3001'])
    } finally { vi.unstubAllEnvs() }
  })

  test('a saved server is named and filled in', () => {
    api.setServer('https://magazin.dardania.test')
    const setOpen = vi.fn()
    const { rerender } = render(<ServerSetting open={false} setOpen={setOpen} />)
    expect(document.querySelector('.login-server b')!.textContent).toBe('magazin.dardania.test')
    rerender(<ServerSetting open setOpen={setOpen} />)
    expect((screen.getByPlaceholderText('magazin.yourcompany.com') as HTMLInputElement).value).toBe('https://magazin.dardania.test')
  })

  test('a local address without a port is also tried on the Magazin port', async () => {
    const ping = vi.spyOn(api, 'ping').mockImplementation(async (u) => u === '192.168.1.20:3001')
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const setOpen = vi.fn(), onConnected = vi.fn()
    render(<ServerSetting open setOpen={setOpen} onConnected={onConnected} />)
    fireEvent.change(screen.getByPlaceholderText('magazin.yourcompany.com'), { target: { value: '192.168.1.20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(ping.mock.calls.map((c) => c[0])).toEqual(['192.168.1.20', '192.168.1.20:3001'])
    expect(onConnected).toHaveBeenCalled()
    vi.advanceTimersByTime(700)
    expect(setOpen).toHaveBeenCalledWith(false)
    vi.useRealTimers()
  })
})

describe('a reset link that cannot be sent', () => {
  test('too many attempts; no connection; anything else; other keys do nothing', async () => {
    const send = vi.spyOn(api, 'forgotPassword')
      .mockRejectedValueOnce(new ApiError(429, 'TOO_MANY_ATTEMPTS', 'x'))
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'x'))
      .mockRejectedValueOnce(new ApiError(500, 'MAIL_FAILED', 'x'))
    render(<ForgotByEmail email="arben@example.com" />)
    const box = screen.getByLabelText('Email')
    fireEvent.keyDown(box, { key: 'a' })
    expect(send).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    expect(await screen.findByText('Too many attempts. Try again in a few minutes.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    expect(await screen.findByText("Can't reach the Magazin server. Check your connection or the server address.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Send link' }))
    expect(await screen.findByText('The email could not be sent. Try again.')).toBeTruthy()
  })
})
