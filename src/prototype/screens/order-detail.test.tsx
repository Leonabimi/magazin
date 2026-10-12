// @vitest-environment jsdom
// order-detail.test.tsx — the order drawer and shop finance: what a shop owes and its credit
// limit are for fin.view. A driver still sees what to collect at the door; the shop sees its own.
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { mzApp } from '../runtime.ts'
import { OrderDetail } from './order-detail.tsx'

afterEach(() => { cleanup(); mzApp.current = null })

const signIn = (permissions: string[]) => { mzApp.current = { live: true, reload: async () => {}, user: { live: true, type: 'staff', permissions } } }
const DRIVER = ['ord.view', 'log.view', 'log.assign']
const MANAGER = ['inv.view', 'ord.view', 'ord.create', 'ord.approve', 'fin.view', 'log.view']

const order = {
  id: 'ORD-1', apiId: 'u1', stage: 'delivery', channel: 'Portal', total: 32.4, amountDue: 32.4, items: 3, placed: '09:00', placedAt: null,
  client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë', contact: 'Arben' }, clientId: 'b1',
  lines: [{ sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', qty: 2, price: 14.4 }, { sku: 'UJE-001', name: 'Ujë Rugove 0.5L × 12', qty: 1, price: 3.6 }],
}
// What each login's GET /businesses gives: the driver's has no limit, balance or terms.
const forDriver = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', address: 'Rr. Nënë Tereza 1', phone: '+383 44 111 222', contact: 'Arben', tier: 'Gold' }
const forManager = { ...forDriver, limit: 6000, balance: 1250, terms: 15 }
const open = (tab: string) => fireEvent.click(screen.getByRole('button', { name: tab }))

describe('the account of a shop in the order drawer', () => {
  test('a driver sees the order, the address details and the amount to collect, and no credit limit or balance', () => {
    signIn(DRIVER)
    render(<OrderDetail order={order} role="driver" products={[]} businesses={[forDriver]} onClose={() => {}} onAdvance={() => {}} />)
    expect(screen.getByText('Market Liria')).toBeTruthy()
    expect(screen.queryByText('Credit limit')).toBeNull()
    expect(screen.queryByText(/credit/i)).toBeNull()
    open('Customer')
    expect(screen.getByText('+383 44 111 222')).toBeTruthy()
    expect(screen.queryByText('Account')).toBeNull()
    expect(screen.queryByText('Balance')).toBeNull()
    expect(screen.queryByText('Payment terms')).toBeNull()
    expect(screen.queryByText(/NaN|€0\.00/)).toBeNull()
    open('Proof')
    expect(screen.getByText(/To collect: .*32\.40/)).toBeTruthy()
  })

  test('warehouse staff see the pick list without the shop\'s credit limit', () => {
    signIn(['inv.view', 'inv.edit', 'inv.receive', 'inv.adjust', 'ord.view', 'log.view'])
    render(<OrderDetail order={{ ...order, stage: 'picking' }} role="warehouse" products={[]} businesses={[forDriver]} onClose={() => {}} />)
    open('Customer')
    expect(screen.queryByText('Account')).toBeNull()
    expect(screen.queryByText('Credit limit')).toBeNull()
  })

  test('the General Manager (fin.view) sees the limit, the balance and the credit check', () => {
    signIn(MANAGER)
    render(<OrderDetail order={{ ...order, stage: 'pending' }} role="manager" products={[]} businesses={[forManager]} onClose={() => {}} />)
    expect(screen.getByText('Credit limit').nextElementSibling!.textContent).toContain('6,000')
    expect(screen.getByText(/Within credit/)).toBeTruthy()
    open('Customer')
    expect(screen.getByText('Account')).toBeTruthy()
    expect(screen.getByText('Balance').nextElementSibling!.textContent).toContain('1,250')
    expect(screen.getByText('pay within 15 days')).toBeTruthy()
  })

  test('a shop still sees its own credit limit on its order', () => {
    signIn(['inv.view', 'ord.view', 'ord.create'])
    render(<OrderDetail order={{ ...order, stage: 'pending' }} role="client" products={[]} businesses={[forManager]} onClose={() => {}} />)
    expect(screen.getByText('Credit limit').nextElementSibling!.textContent).toContain('6,000')
  })
})
