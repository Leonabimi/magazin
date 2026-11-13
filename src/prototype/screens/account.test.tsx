// @vitest-environment jsdom
// account.test.tsx — your own account: "Sign out on all devices", deleting a
// login (at once) or the Owner's workspace (30 days later, with the banner that
// keeps it), and "Download all data"; and the buttons on a person's row in Team
// and on a shop's logins: "Send invite again" (a new link, or the refusal in
// words) and "Reset password" (asked first, then the temporary password shown once).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import { ChangePasswordModal, DeleteAccountModal, DownloadDataButton, ResendInviteButton, ResetPasswordButton } from './account.tsx'
import { DeletionBanner } from '../app-chrome.tsx'
import { mzApp, registerToast } from '../runtime.ts'

const downloadJson = vi.fn()
vi.mock('../invoice-print.ts', () => ({ downloadJson: (...a: unknown[]) => downloadJson(...a) }))

const toasts: string[] = []
let offToast: () => void
const heard: Record<string, unknown[]> = {}
const listen = (name: string) => { heard[name] = []; const fn = (e: Event) => heard[name].push((e as CustomEvent).detail); window.addEventListener(name, fn); return () => window.removeEventListener(name, fn) }
let unlisten: (() => void)[] = []
beforeEach(() => {
  toasts.length = 0
  offToast = registerToast((m) => { toasts.push(m); return 1 })
  unlisten = ['mz:session-ended', 'mz:deletion'].map(listen)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); downloadJson.mockClear(); mzApp.current = null; offToast(); unlisten.forEach((f) => f()) })

const signedIn = (user: Record<string, unknown>) => { mzApp.current = { live: true, reload: vi.fn(), user } as never }

describe('sign out on all devices', () => {
  test('asks once more, then ends every session, this one too', async () => {
    const everywhere = vi.spyOn(api, 'logoutEverywhere').mockResolvedValue({ ok: true })
    const onClose = vi.fn()
    render(<ChangePasswordModal onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out on all devices' }))
    expect(screen.getByText(/has to sign in again, this one too/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(everywhere).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out on all devices' }))
    fireEvent.click(screen.getByRole('button', { name: /Sign out everywhere/ }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(everywhere).toHaveBeenCalledOnce()
    expect(heard['mz:session-ended']).toEqual([{ message: 'Signed out on every device', kind: 'ok' }])
  })
  test('offline: says so and stays signed in', async () => {
    vi.spyOn(api, 'logoutEverywhere').mockRejectedValue(new api.ApiError(0, 'NETWORK', 'cannot reach API'))
    render(<ChangePasswordModal onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign out on all devices' }))
    fireEvent.click(screen.getByRole('button', { name: /Sign out everywhere/ }))
    expect(await screen.findByText(/Can't reach the server/)).toBeTruthy()
    expect(heard['mz:session-ended']).toEqual([])
  })
})

describe('deleting an account', () => {
  test('the Owner: the workspace goes in 30 days; they stay signed in and see the date', async () => {
    signedIn({ type: 'owner', company: 'Dardania Pije' })
    const del = vi.spyOn(api, 'deleteAccount').mockResolvedValue({ ok: true, deleted: 'scheduled', on: '2026-11-23' })
    const onClose = vi.fn()
    render(<DeleteAccountModal onClose={onClose} />)
    expect(screen.getByText(/Deleted 30 days from now/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Download all data/ })).toBeTruthy()
    const go = screen.getByRole('button', { name: /Delete in 30 days/ }) as HTMLButtonElement
    fireEvent.change(screen.getByLabelText(/Your password/), { target: { value: 'pw-123456' } })
    expect(go.disabled).toBe(true)   // the workspace name is still missing
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'dardania pije' } })
    fireEvent.click(go)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(del).toHaveBeenCalledWith('pw-123456', 'dardania pije')
    expect(heard['mz:deletion']).toEqual([{ on: '2026-11-23' }])
    expect(heard['mz:session-ended']).toEqual([])
    expect(toasts[0]).toMatch(/^Dardania Pije will be deleted on .*2026.*download its data or cancel/)
  })
  test('anyone else: their login is closed at once and they are signed out', async () => {
    signedIn({ type: 'staff', company: 'Dardania Pije' })
    vi.spyOn(api, 'deleteAccount').mockResolvedValue({ ok: true, deleted: 'login' })
    render(<DeleteAccountModal onClose={vi.fn()} />)
    expect(screen.getByText("This can't be undone")).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Your password/), { target: { value: 'pw-123456' } })
    fireEvent.click(screen.getByRole('button', { name: /Delete my account/ }))
    await waitFor(() => expect(heard['mz:session-ended']).toEqual([{ message: 'Your account was deleted', kind: 'ok' }]))
    expect(heard['mz:deletion']).toEqual([])
  })
})

describe('the deletion banner', () => {
  test('nothing while no deletion was asked for', () => {
    const { container } = render(<DeletionBanner deletion={null} />)
    expect(container.innerHTML).toBe('')
  })
  test('shows the day, and "Keep the workspace" cancels the deletion', async () => {
    const cancel = vi.spyOn(api, 'cancelDeletion').mockResolvedValue({ ok: true, deletion: null })
    render(<DeletionBanner deletion={{ on: '2026-11-23' }} />)
    expect(screen.getByRole('alert').textContent).toMatch(/will be deleted on .*2026/)
    fireEvent.click(screen.getByRole('button', { name: 'Keep the workspace' }))
    await waitFor(() => expect(heard['mz:deletion']).toEqual([null]))
    expect(cancel).toHaveBeenCalledOnce()
    expect(toasts).toEqual(['Deletion cancelled: the workspace stays.'])
  })
})

describe('download all data', () => {
  test('saves the export as one JSON file named by the day', async () => {
    const data = { format: 'magazin-export', version: 1, orders: [] }
    vi.spyOn(api, 'exportWorkspace').mockResolvedValue(data)
    render(<DownloadDataButton />)
    fireEvent.click(screen.getByRole('button', { name: /Download all data/ }))
    await waitFor(() => expect(downloadJson).toHaveBeenCalledOnce())
    expect(downloadJson.mock.calls[0][0]).toMatch(/^magazin-export-\d{4}-\d\d-\d\d\.json$/)
    expect(downloadJson.mock.calls[0][1]).toBe(data)
  })
  test('a refusal is shown, nothing is saved', async () => {
    vi.spyOn(api, 'exportWorkspace').mockRejectedValue(new api.ApiError(403, 'FORBIDDEN', 'forbidden'))
    render(<DownloadDataButton />)
    fireEvent.click(screen.getByRole('button', { name: /Download all data/ }))
    await waitFor(() => expect(toasts).toEqual(['forbidden']))
    expect(downloadJson).not.toHaveBeenCalled()
  })
})

describe('Send invite again', () => {
  test('a new link is sent; a refusal is toasts in words', async () => {
    const resend = vi.spyOn(api, 'resendInvite').mockResolvedValueOnce({} as never).mockRejectedValueOnce(new api.ApiError(503, 'MAIL_OFF', 'Email is not set up on this server'))
    render(<ResendInviteButton memberId="m1" email="arta@d.test" />)
    const btn = screen.getByRole('button', { name: 'Send invite again' })
    fireEvent.click(btn)
    await waitFor(() => expect(toasts).toEqual(['Invite sent again to arta@d.test']))
    fireEvent.click(btn)
    await waitFor(() => expect(toasts).toEqual(['Invite sent again to arta@d.test', 'Email is not set up on this server']))
    expect(resend).toHaveBeenCalledWith('m1')
    expect((btn as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('Reset password', () => {
  test('asked first ("No" leaves it); then the temporary password, shown once; a refusal in words', async () => {
    const reset = vi.spyOn(api, 'resetPassword').mockResolvedValueOnce({ email: 'arta@d.test', tempPassword: 'Tmp-4821-xyz' })
      .mockRejectedValueOnce(new api.ApiError(403, 'FORBIDDEN', 'Only the owner resets passwords'))
    render(<ResetPasswordButton memberId="m1" name="Arta Krasniqi" />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    expect(screen.getByText('Reset Arta’s password?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(reset).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(await screen.findByText('Tmp-4821-xyz')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('Tmp-4821-xyz')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(toasts).toEqual(['Only the owner resets passwords']))
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeTruthy()
  })
})
