// @vitest-environment jsdom
// order-cards.test.tsx — the phone cards of an order list: every stage reads in words, Cancelled included;
// a card's step button does the step without opening the order, and is left off where it has no label.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { OrderCards } from './order-cards.tsx'

afterEach(cleanup)
const o = (id: string, stage: string) => ({ id, stage, total: 10, items: 1, placed: '12 Aug', client: { name: 'Market Liria', city: 'Prishtinë' }, deliveryDate: null })

test('a cancelled order shows a red "Cancelled" pill, not a bare lower-case word', () => {
  render(<OrderCards orders={[o('ORD-1', 'cancelled'), o('ORD-2', 'pending')]} onOpen={() => {}} />)
  const pills = [...document.querySelectorAll('.ocard .pill')]
  expect(pills.map(p => p.textContent)).toEqual(['Cancelled', 'Pending approval'])
  expect(pills[0].classList.contains('danger')).toBe(true)
})

test("a card's step button does the step, without opening the order; no label, no button", () => {
  const open = vi.fn(), act = vi.fn()
  render(<OrderCards orders={[o('ORD-1', 'pending'), o('ORD-2', 'picking')]} onOpen={open} onAction={act} actionLabel={(x) => x.stage === 'pending' ? 'Approve' : ''} />)
  const buttons = document.querySelectorAll<HTMLButtonElement>('.ocard-cta')
  expect(buttons).toHaveLength(1)
  fireEvent.click(buttons[0])
  expect(act).toHaveBeenCalledWith(expect.objectContaining({ id: 'ORD-1' }))
  expect(open).not.toHaveBeenCalled()
})
