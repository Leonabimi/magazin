// @vitest-environment jsdom
// pwa.test.ts — the service worker: an update reloads the page, but the first
// visit doesn't (that reload would wipe a half-typed sign-in form).
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules() })

async function start(controller: object | null) {
  vi.stubEnv('PROD', true)
  const listeners: Record<string, () => void> = {}
  const sw = {
    controller,
    register: vi.fn().mockResolvedValue({ waiting: null, addEventListener: vi.fn(), update: vi.fn().mockResolvedValue(undefined) }),
    addEventListener: (ev: string, fn: () => void) => { listeners[ev] = fn },
  }
  Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true })
  const reload = vi.fn()
  Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true })
  const { registerPWA } = await import('./pwa.ts')
  registerPWA()
  window.dispatchEvent(new Event('load'))
  await vi.waitFor(() => expect(listeners.controllerchange).toBeTypeOf('function'))
  return { change: () => listeners.controllerchange(), reload }
}

test('first visit: the worker taking control does not reload the page', async () => {
  const { change, reload } = await start(null)
  change()
  expect(reload).not.toHaveBeenCalled()
  change()                                   // a later update does
  expect(reload).toHaveBeenCalledOnce()
})

test('an update replacing a running worker reloads once', async () => {
  const { change, reload } = await start({})
  change(); change()
  expect(reload).toHaveBeenCalledOnce()
})
