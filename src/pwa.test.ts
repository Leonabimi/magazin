// @vitest-environment jsdom
// pwa.test.ts — the service worker: an update reloads the page, but the first
// visit doesn't (that reload would wipe a half-typed sign-in form); a waiting or
// newly installed version is offered with a Reload button. Installing: the
// browser's prompt, iPhone's "Add to Home Screen", nothing inside the apps.
import { afterEach, expect, test, vi } from 'vitest'

const toast = vi.hoisted(() => vi.fn())
vi.mock('./prototype/runtime.ts', async (orig) => ({ ...(await orig<object>()), toast }))

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); toast.mockReset(); delete window.Capacitor })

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

test('a version already waiting, or one that finishes installing, is offered with Reload', async () => {
  vi.stubEnv('PROD', true)
  const waiting = { postMessage: vi.fn() }
  const regListeners: Record<string, () => void> = {}
  const reg = { waiting, addEventListener: (ev: string, fn: () => void) => { regListeners[ev] = fn }, update: vi.fn().mockResolvedValue(undefined), installing: null as null | object }
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller: {}, register: vi.fn().mockResolvedValue(reg), addEventListener: vi.fn() }, configurable: true })
  const { registerPWA } = await import('./pwa.ts')
  registerPWA()
  window.dispatchEvent(new Event('load'))
  await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('A new version of Magazin is ready', expect.objectContaining({ kind: 'info' })))
  toast.mock.calls[0][1].action.fn()
  expect(waiting.postMessage).toHaveBeenCalledWith('SKIP_WAITING')

  // Another update arrives while the app is open. (Earlier tests' pages listen too: count from here.)
  const before = toast.mock.calls.length
  let onState = () => {}
  const installing = { state: 'installing', postMessage: vi.fn(), addEventListener: (_: string, fn: () => void) => { onState = fn } }
  reg.installing = installing
  regListeners.updatefound()
  onState()
  expect(toast).toHaveBeenCalledTimes(before)     // still installing
  installing.state = 'installed'
  onState()
  expect(toast).toHaveBeenCalledTimes(before + 1)
  toast.mock.calls[before][1].action.fn()
  expect(installing.postMessage).toHaveBeenCalledWith('SKIP_WAITING')
})

test('no service worker to register: the app carries on', async () => {
  vi.stubEnv('PROD', true)
  const register = vi.fn().mockRejectedValue(new Error('blocked'))
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller: null, register, addEventListener: vi.fn() }, configurable: true })
  const { registerPWA } = await import('./pwa.ts')
  registerPWA()
  window.dispatchEvent(new Event('load'))
  await vi.waitFor(() => expect(register).toHaveBeenCalled())
  expect(toast).not.toHaveBeenCalled()
})

test('installing: the browser\'s own prompt when it offers one; accepted or not', async () => {
  const { registerPWA, installKind, promptInstall, onInstallChange } = await import('./pwa.ts')
  registerPWA()
  expect(installKind()).toBeNull()
  expect(await promptInstall()).toBe(false)
  const changed = vi.fn()
  const off = onInstallChange(changed)
  const offer = (outcome: string) => Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn().mockResolvedValue(undefined), userChoice: Promise.resolve({ outcome }) })
  const ev = offer('accepted')
  window.dispatchEvent(ev)
  expect(ev.defaultPrevented).toBe(true)
  expect(changed).toHaveBeenCalledTimes(1)
  expect(installKind()).toBe('prompt')
  expect(await promptInstall()).toBe(true)
  expect(ev.prompt).toHaveBeenCalled()
  expect(installKind()).toBeNull()               // used up
  window.dispatchEvent(offer('dismissed'))
  expect(await promptInstall()).toBe(false)
  // Installed from the browser's menu instead: say so.
  window.dispatchEvent(new Event('appinstalled'))
  expect(toast).toHaveBeenCalledWith('Magazin is installed on this device', { kind: 'ok' })
  off()
  window.dispatchEvent(offer('accepted'))
  expect(changed).toHaveBeenCalledTimes(5)       // not after unsubscribing
})

test('iPhone Safari is told about "Add to Home Screen"; Chrome on iPhone and the phone app are not', async () => {
  const { installKind, registerPWA } = await import('./pwa.ts')
  const as = (ua: string) => {
    Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true })
  }
  as('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
  expect(installKind()).toBe('ios')
  as('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15')
  expect(installKind()).toBe('ios')              // an iPad asks for the desktop site
  as('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1')
  expect(installKind()).toBeNull()
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }
  expect(installKind()).toBeNull()
  const add = vi.spyOn(window, 'addEventListener')
  registerPWA()
  expect(add).not.toHaveBeenCalled()
  // Back to jsdom's own.
  for (const k of ['userAgent', 'maxTouchPoints']) delete (navigator as unknown as Record<string, unknown>)[k]
})
