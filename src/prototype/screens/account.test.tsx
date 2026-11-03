// @vitest-environment jsdom
// account.test.tsx — the buttons on a person's row in Team and on a shop's
// logins: "Send invite again" (a new link, or the refusal in words) and
// "Reset password" (asked first, then the temporary password shown once).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { registerToast } from '../runtime.ts'
import { ResendInviteButton, ResetPasswordButton } from './account.tsx'

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); off(); said.length = 0 })
const listen = () => { off = registerToast((m: string) => { said.push(m); return 1 }) }

describe('Send invite again', () => {
  test('a new link is sent; a refusal is said in words', async () => {
    listen()
    const resend = vi.spyOn(api, 'resendInvite').mockResolvedValueOnce({} as never).mockRejectedValueOnce(new ApiError(503, 'MAIL_OFF', 'Email is not set up on this server'))
    render(<ResendInviteButton memberId="m1" email="arta@d.test" />)
    const btn = screen.getByRole('button', { name: 'Send invite again' })
    fireEvent.click(btn)
    await waitFor(() => expect(said).toEqual(['Invite sent again to arta@d.test']))
    fireEvent.click(btn)
    await waitFor(() => expect(said).toEqual(['Invite sent again to arta@d.test', 'Email is not set up on this server']))
    expect(resend).toHaveBeenCalledWith('m1')
    expect((btn as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('Reset password', () => {
  test('asked first ("No" leaves it); then the temporary password, shown once; a refusal in words', async () => {
    listen()
    const reset = vi.spyOn(api, 'resetPassword').mockResolvedValueOnce({ email: 'arta@d.test', tempPassword: 'Tmp-4821-xyz' })
      .mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Only the owner resets passwords'))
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
    await waitFor(() => expect(said).toEqual(['Only the owner resets passwords']))
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeTruthy()
  })
})
