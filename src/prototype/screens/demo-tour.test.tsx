// @vitest-environment jsdom
// demo-tour.test.tsx — the 60-second product tour: it plays by itself, pauses
// and keeps its place, steps by button, step bar and keys, and ends with the
// right way out (explore the sample in demo builds, sign in in production).
// The spotlight on a computer (card under, over or at the bottom) and on a phone
// (docked; dropped when the card would hide it); space pauses.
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

describe('the spotlight', () => {
  const rect = (top: number, height: number, left = 200, width = 600) => ({ top, left, width, height, bottom: top + height, right: left + width, x: left, y: top, toJSON() {} }) as DOMRect
  const target = (r: DOMRect) => {
    const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'kpi-grid' }))
    el.getBoundingClientRect = () => r
    el.scrollIntoView = vi.fn()
    return el
  }
  const screenSize = (w: number, h: number, still = false) => {
    Object.defineProperty(window, 'innerWidth', { value: w, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: h, configurable: true })
    window.matchMedia = ((q: string) => ({ matches: still && q.includes('reduce'), media: q })) as never
  }
  const card = () => document.querySelector<HTMLElement>('.tour-cap')!
  const hole = () => document.querySelector<HTMLElement>('.tour-hole')
  afterEach(() => { document.querySelectorAll('.kpi-grid').forEach((e) => e.remove()); screenSize(1024, 768) })
  /** Step 2 ("One command center") lights up .kpi-grid. */
  const toStep2 = () => { fireEvent.click(screen.getByRole('button', { name: 'Next' })); wait(250); wait(550) }

  test('on a computer: the first visible match is lit, scrolled to the centre; the card goes under it, over it, or at the bottom', () => {
    vi.useFakeTimers()
    screenSize(1280, 800)
    const hidden = target(rect(0, 0))
    const el = target(rect(100, 120))
    tour()
    window.dispatchEvent(new Event('scroll'))       // before it is found: nothing to follow
    toStep2()
    expect(hidden.scrollIntoView).not.toHaveBeenCalled()
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    expect(el.style.scrollMarginTop).toBe('96px')
    expect(hole()!.style.top).toBe('94px')
    expect(card().style.top).toBe('240px')            // under it
    el.getBoundingClientRect = () => rect(500, 200)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(card().style.top).toBe('280px')            // over it
    el.getBoundingClientRect = () => rect(50, 700)
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(card().style.top).toBe('584px')            // neither fits: the bottom
    el.remove()
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(hole()).toBeNull()                          // gone from the page: the card is centred
    expect(card().className).toContain('is-center')
  })

  test('on a phone: scrolled to the top, the card docked; a spotlight hidden by the card is dropped; still motion scrolls at once', () => {
    vi.useFakeTimers()
    screenSize(375, 700, true)
    const el = target(rect(100, 120, 8, 359))
    tour()
    toStep2()
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
    expect(el.style.scrollMarginTop).toBe('72px')
    expect(card().className).toContain('is-docked')
    expect(hole()).toBeTruthy()
    el.getBoundingClientRect = () => rect(500, 120, 8, 359)
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(hole()).toBeNull()
  })

  test('space pauses and plays (not on a focused button, which it presses); other keys do nothing', () => {
    tour()
    fireEvent.keyDown(window, { key: ' ' })
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Play' }), { key: ' ' })
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'a' })
    expect(title()).toBe('Welcome to Magazin')
    fireEvent.keyDown(window, { key: ' ' })
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy()
  })
})
