// @vitest-environment jsdom
// command-palette.test.tsx — Ctrl/⌘+K: an order found by its code opens on
// Orders (the same way a tapped notification does), a shop goes to Businesses.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CommandPalette } from './improvements.tsx'
import { useOrderFromPush } from '../native-push.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const orders = [
  { id: 'ORD-30104', stage: 'delivered', client: { name: 'Market Fresku' } },
  { id: 'ORD-30101', stage: 'pending', client: { name: 'Kafe Liria' } },
]
const businesses = [{ id: 'b1', name: 'Kafe Liria', city: 'Prishtinë' }]

/** Stands in for the Orders screen: opens what it is asked to. */
function OrdersScreen({ onOpen }: { onOpen: (o: { id: string }) => void }) {
  useOrderFromPush(orders, onOpen)
  return null
}

describe('the command palette', () => {
  test('picking an order goes to Orders and opens that order', () => {
    const nav = vi.fn()
    const opened = vi.fn()
    render(<><CommandPalette open onClose={() => {}} onNavigate={nav} orders={orders} businesses={businesses} /><OrdersScreen onOpen={opened} /></>)
    const input = screen.getByPlaceholderText('Search orders, businesses, SKUs, employees, or jump to…')
    fireEvent.change(input, { target: { value: 'ORD-30104' } })
    expect(screen.getByText('Market Fresku · Delivered')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(nav).toHaveBeenCalledWith('orders')
    expect(opened).toHaveBeenCalledWith(orders[0])
  })

  test('an Orders screen that mounts after the pick still opens it', () => {
    const opened = vi.fn()
    const { rerender } = render(<CommandPalette open onClose={() => {}} onNavigate={() => {}} orders={orders} />)
    const input = screen.getByPlaceholderText('Search orders, businesses, SKUs, employees, or jump to…')
    fireEvent.change(input, { target: { value: '30101' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    rerender(<OrdersScreen onOpen={opened} />)
    expect(opened).toHaveBeenCalledWith(orders[1])
  })

  test('a shop goes to Businesses and opens nothing', () => {
    const nav = vi.fn()
    const opened = vi.fn()
    render(<><CommandPalette open onClose={() => {}} onNavigate={nav} orders={orders} businesses={businesses} /><OrdersScreen onOpen={opened} /></>)
    const input = screen.getByPlaceholderText('Search orders, businesses, SKUs, employees, or jump to…')
    fireEvent.change(input, { target: { value: 'prishtine' } })   // by city, accents ignored
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(nav).toHaveBeenCalledWith('businesses')
    expect(opened).not.toHaveBeenCalled()
  })
})
