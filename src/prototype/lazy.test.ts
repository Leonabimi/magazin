// @vitest-environment jsdom
// lazy.test.ts — screens loaded on demand (lazy.ts): a screen whose file can't be
// fetched after a new release reloads the app once to get the new files; offline,
// or a second time, the error stands. Idle-time preloading.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { lazyScreen, preload } from './lazy.ts'

const reload = vi.fn()
beforeEach(() => {
  sessionStorage.clear()
  reload.mockReset()
  Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))

describe('a screen that will not load', () => {
  test('online: the app reloads once for the new files; the next failure is shown', async () => {
    const s = lazyScreen(gone, 'Orders')
    let settled = false
    void s.preload().then(() => { settled = true })
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(sessionStorage.getItem('mz_chunk_reload')).toBe('1')
    expect(settled).toBe(false)                       // waits for the reload
    // After that reload it still fails: no loop of reloads.
    await lazyScreen(gone, 'Orders').preload()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('offline: no reload (it would show the browser’s offline page)', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      await lazyScreen(gone, 'Orders').preload()
      expect(reload).not.toHaveBeenCalled()
    } finally { delete (navigator as unknown as Record<string, unknown>).onLine }
  })

  test('a screen that loads clears the mark, so a later release can reload again', async () => {
    sessionStorage.setItem('mz_chunk_reload', '1')
    await lazyScreen(async () => ({ Orders: () => null }), 'Orders').preload()
    expect(sessionStorage.getItem('mz_chunk_reload')).toBeNull()
  })
})

describe('preload', () => {
  test('when the browser is idle, or after a moment where it has no idle callback', () => {
    const a = { preload: vi.fn(async () => {}) }
    const idle = vi.fn((cb: () => void) => cb())
    vi.stubGlobal('requestIdleCallback', idle)
    preload(a)
    expect(idle).toHaveBeenCalledWith(expect.any(Function), { timeout: 4000 })
    expect(a.preload).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
    vi.useFakeTimers()
    const had = (window as { requestIdleCallback?: unknown }).requestIdleCallback
    delete (window as { requestIdleCallback?: unknown }).requestIdleCallback
    preload(a)
    expect(a.preload).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1500)
    expect(a.preload).toHaveBeenCalledTimes(2)
    if (had) (window as { requestIdleCallback?: unknown }).requestIdleCallback = had
  })
})
