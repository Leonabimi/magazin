// @vitest-environment jsdom
// settings-states.test.tsx — Workspace settings in the states a set-up workspace
// doesn't have: a new one with nothing filled in (the defaults, "Your company");
// leaving before it loads; a save with no network or no reason given; moving from
// Spain back to Kosovo; the fiscal register intact with older invoices, changed
// after issue, or not checkable; and receipt settings refused without a reason.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { WorkspaceInfo } from '../../api.ts'
import { registerToast } from '../runtime.ts'
import { WorkspaceSettingsScreen } from './settings.tsx'

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); off(); said.length = 0 })
const listen = () => { off = registerToast((m: string) => { said.push(m); return 1 }) }
const quiet = () => vi.spyOn(api, 'billing').mockReturnValue(new Promise(() => {}))
const ws = (o: Partial<WorkspaceInfo> = {}): WorkspaceInfo => ({ name: 'Dardania Pije', vat_id: '811234567', address: 'Prishtinë', country: 'XK', deliveryDays: [1, 2, 3, 4, 5], orderCutoff: '16:00', minOrder: 0, deliveryDates: [], ...o } as WorkspaceInfo)

describe('Workspace settings', () => {
  test('a new workspace with nothing filled in: the defaults, and "Your company" on the preview', async () => {
    quiet()
    vi.spyOn(api, 'workspace').mockResolvedValue({ name: '' } as WorkspaceInfo)
    render(<WorkspaceSettingsScreen live />)
    expect(await screen.findByText('Your company')).toBeTruthy()
    expect((screen.getByLabelText('Country') as HTMLSelectElement).value).toBe('XK')
    expect((screen.getByLabelText('Order cut-off') as HTMLInputElement).value).toBe('16:00')
    expect((screen.getByLabelText('Minimum order (€, 0 = none)') as HTMLInputElement).value).toBe('0')
    expect(screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
    expect(screen.getByText(/Add your tax ID and address/)).toBeTruthy()
    expect(screen.queryByLabelText('Fiscal receipts')).toBeNull()   // no country: no receipts section
  })

  test('leaving before the details load (or fail to), or before the receipt settings load, changes nothing', async () => {
    quiet()
    const answers: ((w: WorkspaceInfo) => void)[] = []
    const fails: ((e: Error) => void)[] = []
    vi.spyOn(api, 'workspace').mockImplementation(() => new Promise((ok, no) => { answers.push(ok); fails.push(no) }))
    render(<WorkspaceSettingsScreen live />)
    cleanup(); answers[0](ws())
    render(<WorkspaceSettingsScreen live />)
    cleanup(); fails[1](new Error('gone'))
    render(<WorkspaceSettingsScreen live />)
    answers[2](ws())
    await screen.findByLabelText('Legal name')
    await waitFor(() => expect(answers).toHaveLength(4))   // the receipt settings ask too
    cleanup(); answers[3](ws())
    await new Promise((r) => setTimeout(r, 10))
    expect(document.body.textContent).toBe('')
  })

  test('a save with no network says so; one refused with no reason says "Could not save"; a saved one without dates', async () => {
    quiet(); listen()
    vi.spyOn(api, 'workspace').mockResolvedValue(ws({ deliveryDates: undefined }))
    const save = vi.spyOn(api, 'updateWorkspace')
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'Failed to fetch'))
      .mockRejectedValueOnce(new Error(''))
      .mockResolvedValueOnce(ws({ phone: '+383 38 123 456', deliveryDates: undefined }))
    const onSaved = vi.fn()
    render(<WorkspaceSettingsScreen live onSaved={onSaved} />)
    fireEvent.change(await screen.findByLabelText('Phone'), { target: { value: '+383 38 123 456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText("Can't reach the server — try again when you're online.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Could not save')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(save).toHaveBeenCalledTimes(3)
    expect(said).toEqual(['Settings saved'])
    expect(screen.queryByText(/A shop ordering now can pick/)).toBeNull()
  })

  test('moving from Spain back to Kosovo warns about the VAT rates of new products', async () => {
    quiet()
    vi.spyOn(api, 'workspace').mockResolvedValue(ws({ country: 'ES', vat_id: 'B12345678' }))
    render(<WorkspaceSettingsScreen live />)
    expect(await screen.findByLabelText('Tax ID (NIF)')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'XK' } })
    expect(screen.getByText("New products will use Kosovo's VAT rates. Existing products keep their rate until you edit them.")).toBeTruthy()
    expect(screen.getByLabelText('Tax ID (NUI)')).toBeTruthy()
  })
})

describe('the fiscal register', () => {
  const open = async () => {
    quiet(); listen()
    vi.spyOn(api, 'workspace').mockResolvedValue(ws())
    render(<WorkspaceSettingsScreen live />)
    return screen.findByRole('button', { name: 'Check the register' })
  }

  test('intact, with invoices from before the register', async () => {
    vi.spyOn(api, 'fiscalJournal').mockResolvedValue({ ok: true, documents: 12, problems: [], beforeRegister: 3 })
    fireEvent.click(await open())
    expect((await screen.findByRole('status')).textContent).toBe('Intact: 12 documents, none changed since issue. 3 older invoices were issued before the register started.')
  })

  test('changed after issue: each document named', async () => {
    vi.spyOn(api, 'fiscalJournal').mockResolvedValue({ ok: false, documents: 12, problems: ['INV-2026-00007: total changed', 'CN-2026-00002: missing'], beforeRegister: 0 })
    fireEvent.click(await open())
    const box = await screen.findByRole('status')
    expect(box.textContent).toContain('Changed after issue:')
    expect([...box.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['INV-2026-00007: total changed', 'CN-2026-00002: missing'])
  })

  test('a check that fails says why, or "Could not check the register" with no reason', async () => {
    vi.spyOn(api, 'fiscalJournal').mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'missing permission adm.billing')).mockRejectedValueOnce(new Error(''))
    const check = await open()
    fireEvent.click(check)
    await waitFor(() => expect(said).toEqual(['missing permission adm.billing']))
    fireEvent.click(check)
    await waitFor(() => expect(said.at(-1)).toBe('Could not check the register'))
  })
})

describe('receipts for individual customers', () => {
  test('saved with unit and POS; a refusal with no reason says "Could not save"; leaving before it loads is fine', async () => {
    quiet(); listen()
    vi.spyOn(api, 'workspace').mockResolvedValue(ws({ fiscal_mode: 'test', fiscal_unit: '01', fiscal_pos: '02' }))
    const save = vi.spyOn(api, 'updateWorkspace').mockRejectedValueOnce(new Error('')).mockResolvedValueOnce(ws({ fiscal_mode: 'test', fiscal_unit: '03', fiscal_pos: '02' }))
    render(<WorkspaceSettingsScreen live />)
    expect((await screen.findByLabelText('Unit number (ATK)') as HTMLInputElement).value).toBe('01')
    expect(screen.getByText(/Test receipts are for trying the flow/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Unit number (ATK)'), { target: { value: '03' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save receipt settings' }))
    await waitFor(() => expect(said).toEqual(['Could not save']))
    fireEvent.click(screen.getByRole('button', { name: 'Save receipt settings' }))
    await waitFor(() => expect(said.at(-1)).toBe('Settings saved'))
    expect(save.mock.calls[1][0]).toEqual({ fiscalMode: 'test', fiscalUnit: '03', fiscalPos: '02' })
    expect((screen.getByRole('button', { name: 'Save receipt settings' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
