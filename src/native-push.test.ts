// @vitest-environment jsdom
// native-push.test.ts — push notifications in the phone app (native-push.ts), with
// Capacitor's plugin stood in: asked for only on a phone, signed in to a server
// that can reach that platform; permission, Android's "orders" channel, the
// device token sent with the app's language; a tapped notification opens its
// order; signing out forgets the token.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const push = vi.hoisted(() => ({
  listeners: {} as Record<string, (x: any) => void>,
  available: true,
  perm: 'granted',
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  createChannel: vi.fn(async () => {}),
  register: vi.fn(async () => {}),
  registerPush: vi.fn(async () => ({})),
  forgetPush: vi.fn(async () => ({})),
  reload: vi.fn(),
}))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ available: async () => ({ value: push.available }) }) }))
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    checkPermissions: push.checkPermissions, requestPermissions: push.requestPermissions,
    createChannel: push.createChannel, register: push.register,
    addListener: async (name: string, f: (x: any) => void) => { push.listeners[name] = f },
  },
}))
vi.mock('./api.ts', () => ({ default: { registerPush: push.registerPush, forgetPush: push.forgetPush } }))
vi.mock('./prototype/runtime.ts', () => ({ mzApp: { current: { reload: push.reload } } }))

const onPhone = (platform: string) => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform } }
const live = { live: true, push: ['android', 'ios'] }
/** A fresh copy of the module: it registers its listeners once per app start. */
const load = async () => { vi.resetModules(); return import('./native-push.ts') }

beforeEach(() => {
  vi.clearAllMocks()
  for (const k of Object.keys(push.listeners)) delete push.listeners[k]
  push.available = true
  push.perm = 'granted'
  push.checkPermissions.mockImplementation(async () => ({ receive: push.perm }))
  push.requestPermissions.mockImplementation(async () => ({ receive: 'granted' }))
  delete window.Capacitor
  localStorage.clear()
})

describe('setupPush', () => {
  test('nothing in a browser, for the offline demo, or when the server has no keys for this platform', async () => {
    const { setupPush } = await load()
    await setupPush(live)
    onPhone('ios')
    await setupPush({ live: false, push: ['ios'] })
    await setupPush({ live: true, push: ['android'] })
    await setupPush(null)
    expect(push.checkPermissions).not.toHaveBeenCalled()
  })

  test('an Android build without Firebase set up is left alone', async () => {
    const { setupPush } = await load()
    onPhone('android')
    push.available = false
    await setupPush(live)
    expect(push.checkPermissions).not.toHaveBeenCalled()
  })

  test('Android: asks once, makes the "orders" channel, sends the token with the language', async () => {
    const { setupPush } = await load()
    onPhone('android')
    push.perm = 'prompt'
    await setupPush(live)
    expect(push.requestPermissions).toHaveBeenCalledTimes(1)
    expect(push.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'orders', importance: 4 }))
    expect(push.register).toHaveBeenCalled()
    push.listeners.registration({ value: 'tok-1' })
    expect(push.registerPush).toHaveBeenCalledWith('tok-1', 'android', expect.stringMatching(/^(en|sq)$/))
    expect(localStorage.getItem('mz_push_token')).toBe('tok-1')
    // Signing in again registers again, without a second set of listeners.
    const before = Object.keys(push.listeners).length
    await setupPush(live)
    expect(push.register).toHaveBeenCalledTimes(2)
    expect(Object.keys(push.listeners)).toHaveLength(before)
  })

  test('iPhone: no channel; a refusal stops there', async () => {
    const { setupPush } = await load()
    onPhone('ios')
    push.perm = 'denied'
    await setupPush(live)
    expect(push.register).not.toHaveBeenCalled()
    push.perm = 'granted'
    await setupPush(live)
    expect(push.createChannel).not.toHaveBeenCalled()
    expect(push.register).toHaveBeenCalled()
  })

  test('a failure is logged, not thrown; a failed registration is logged', async () => {
    const { setupPush } = await load()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onPhone('ios')
    push.checkPermissions.mockRejectedValueOnce(new Error('no plugin'))
    await expect(setupPush(live)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith('push setup failed', expect.any(Error))
    await setupPush(live)
    push.listeners.registrationError({ error: 'APNs down' })
    expect(warn).toHaveBeenCalledWith('push registration failed', 'APNs down')
    warn.mockRestore()
  })

  test('a tapped notification opens its order and refreshes; one without an order does nothing', async () => {
    const { setupPush } = await load()
    onPhone('android')
    await setupPush(live)
    const opened = vi.fn()
    window.addEventListener('mz:open-order', opened)
    push.listeners.pushNotificationActionPerformed({ notification: { data: {} } })
    expect(opened).not.toHaveBeenCalled()
    push.listeners.pushNotificationActionPerformed({ notification: { data: { code: 'ORD-30157' } } })
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toBe('ORD-30157')
    expect(push.reload).toHaveBeenCalled()
    window.removeEventListener('mz:open-order', opened)
  })
})

describe('forgetPush', () => {
  test('signing out forgets this phone’s token on the server, once', async () => {
    const { forgetPush } = await load()
    await forgetPush()
    expect(push.forgetPush).not.toHaveBeenCalled()
    localStorage.setItem('mz_push_token', 'tok-9')
    await forgetPush()
    expect(push.forgetPush).toHaveBeenCalledWith('tok-9')
    expect(localStorage.getItem('mz_push_token')).toBeNull()
  })
})
