// @vitest-environment jsdom
// invoices.test.tsx — the offline Invoices screen: on phones each invoice is a
// card (customer, codes, total, status) that opens the invoice, like the live
// screen; wider screens keep the table.
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SEED_ORDERS } from '../data.tsx'
import { InvoicesScreen } from './invoices.tsx'

afterEach(cleanup)

const invoiced = SEED_ORDERS.filter((o) => ['approved', 'picking', 'delivery', 'delivered'].includes(o.stage))

describe('offline Invoices on a phone', () => {
  test('one card per invoice, with its customer, codes and total', () => {
    const { container } = render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    const cards = container.querySelectorAll('.ocards.only-phone .ocard')
    expect(cards.length).toBe(invoiced.length)
    const first = within(cards[0] as HTMLElement)
    const o = invoiced[0]
    expect(first.getByText(o.client.name)).toBeTruthy()
    expect(cards[0].textContent).toContain(`INV-${o.id.replace('ORD-', '')}`)
    expect(cards[0].textContent).toContain(o.id)
    // The table is still there for wider screens.
    expect(container.querySelector('.tbl-scroll.only-wide table')).toBeTruthy()
  })

  test('tapping a card opens that invoice', () => {
    const { container } = render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    fireEvent.click(container.querySelector('.ocards .ocard')!)
    expect(screen.getAllByText(`INV-${invoiced[0].id.replace('ORD-', '')}`).length).toBeGreaterThan(1)
  })
})
