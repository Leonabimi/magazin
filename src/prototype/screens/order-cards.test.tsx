// @vitest-environment jsdom
// order-cards.test.tsx — the phone cards of an order list: every stage reads in words, Cancelled included.
import { afterEach, expect, test } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { OrderCards } from './order-cards.tsx'

afterEach(cleanup)
const o = (id: string, stage: string) => ({ id, stage, total: 10, items: 1, placed: '12 Aug', client: { name: 'Market Liria', city: 'Prishtinë' }, deliveryDate: null })

test('a cancelled order shows a red "Cancelled" pill, not a bare lower-case word', () => {
  render(<OrderCards orders={[o('ORD-1', 'cancelled'), o('ORD-2', 'pending')]} onOpen={() => {}} />)
  const pills = [...document.querySelectorAll('.ocard .pill')]
  expect(pills.map(p => p.textContent)).toEqual(['Cancelled', 'Pending approval'])
  expect(pills[0].classList.contains('danger')).toBe(true)
})
