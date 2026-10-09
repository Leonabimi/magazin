// @vitest-environment jsdom
// demo-tour.test.tsx — the 60-second product tour: it plays by itself, pauses
// and keeps its place, steps by button, step bar and keys, and ends with the
// right way out (explore the sample in demo builds, sign in in production).
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DemoTour } from './demo-tour.tsx'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetModules(); vi.doUnmock('../session.ts') })

function tour(Tour = DemoTour) {
  const props = { route: 'dashboard', setRoute: vi.fn(), onExit: vi.fn(), onEnter: vi.fn() }
  render(<Tour {...props} />)
  return props
}
const title = () => screen.getByRole('dialog').querySelector('h2')?.textContent
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

describe('product tour', () => {
  test('plays by itself; pausing keeps the step, playing goes on', () => {
    vi.useFakeTimers()
    tour()
    expect(title()).toBe('Welcome to Magazin')
    wait(6500)
    expect(title()).toBe('One command center')
    wait(3000)                                   // its target isn't in this test page: shown centred
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    wait(30000)
    expect(title()).toBe('One command center')
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    wait(6500)
    expect(title()).toBe('The shops you supply')
  })

  test('next, the step bar and the arrow keys open each step’s screen; Esc and ✕ close', () => {
    const p = tour()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(title()).toBe('One command center')
    fireEvent.click(screen.getByRole('button', { name: 'Step 5: Every order in one place' }))
    expect(p.setRoute).toHaveBeenLastCalledWith('orders')
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(title()).toBe('Your live catalog')
    expect(p.setRoute).toHaveBeenLastCalledWith('inventory')
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Close the tour' }))
    expect(p.onExit).toHaveBeenCalledTimes(2)
  })

  test('demo builds end with "Start exploring"; "Watch again" starts over', () => {
    const p = tour()
    fireEvent.click(screen.getByRole('button', { name: /^Step 10:/ }))
    expect(title()).toBe("That's Magazin.")
    fireEvent.click(screen.getByRole('button', { name: /Start exploring/ }))
    expect(p.onEnter).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Watch again/ }))
    expect(title()).toBe('Welcome to Magazin')
    expect(p.setRoute).toHaveBeenLastCalledWith('dashboard')
  })

  test('production builds (VITE_DEMO=0) end with "Sign in", which closes the tour', async () => {
    vi.doMock('../session.ts', () => ({ DEMO_MODE: false }))
    const { DemoTour: ProdTour } = await import('./demo-tour.tsx')
    const p = tour(ProdTour)
    fireEvent.click(screen.getByRole('button', { name: /^Step 10:/ }))
    expect(screen.getByText('Sign in with your Magazin account to start.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Start exploring/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }))
    expect(p.onExit).toHaveBeenCalled()
  })
})
