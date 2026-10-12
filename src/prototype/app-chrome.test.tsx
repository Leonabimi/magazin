// @vitest-environment jsdom
// app-chrome.test.tsx — the offline banner: a delivery the server refused turns
// it into a button that lists what each one held, until the driver marks it done.
import { afterEach, describe, expect, test } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '../api.ts'
import { OfflineBanner } from './app-chrome.tsx'
import { clearOutbox, keepUnsent, unsent } from './outbox.ts'

afterEach(() => { cleanup(); clearOutbox(); localStorage.clear() })

describe('deliveries that could not be sent', () => {
  test('the banner opens their list: order, shop, reason, cash, returns, empties; Done clears each', () => {
    keepUnsent({
      apiId: 'a1', code: 'ORD-30157', shop: 'Market Liria', at: '2026-10-12T08:30:00.000Z', cash: 20,
      names: { 'BIR-001': 'Birra Peja', crate: 'Arkë Peja' },
      returns: { 'BIR-001': { qty: '2', reason: 'damaged' } }, empties: { crate: '3' },
    }, new ApiError(422, 'WRONG_STAGE', 'x', { stage: 'delivered' }))
    render(<OfflineBanner />)
    fireEvent.click(screen.getByRole('button', { name: "1 delivery couldn't be sent" }))
    const dialog = document.querySelector('.modal')!
    expect(dialog.textContent).toContain('ORD-30157 · Market Liria')
    expect(dialog.textContent).toContain('ORD-30157 was already delivered by someone else.')
    expect(dialog.textContent).toContain('€20.00')
    expect(dialog.textContent).toContain('2 × Birra Peja (Damaged)')
    expect(dialog.textContent).toContain('3 × Arkë Peja')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(unsent()).toEqual([])
    expect(document.querySelector('.modal, .offline-banner')).toBeNull()
  })
  test('a new refusal shows up without a reload', () => {
    render(<OfflineBanner />)
    expect(document.querySelector('.offline-banner')).toBeNull()
    act(() => { keepUnsent({ apiId: 'a2', code: 'ORD-2', at: '2026-10-12T09:00:00.000Z' }, new ApiError(404, 'NOT_FOUND', 'order not found')) })
    expect(screen.getByRole('button', { name: "1 delivery couldn't be sent" })).toBeTruthy()
  })
})
