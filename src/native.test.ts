// @vitest-environment jsdom
// native.test.ts — the phone app's own setup (native.ts), with Capacitor's
// plugins stood in: platform hooks for the CSS, the status bar following dark
// mode, the keyboard flag, the splash, haptics, and Android's back button
// closing the top-most sheet before it leaves the app.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const cap = vi.hoisted(() => ({
  listeners: {} as Record<string, () => void>,
  minimizeApp: vi.fn(),
  impact: vi.fn(() => Promise.resolve()),
  notification: vi.fn(() => Promise.resolve()),
  setStyle: vi.fn(() => Promise.resolve()),
  hide: vi.fn(() => Promise.resolve()),
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: (n: string, f: () => void) => { cap.listeners[n] = f }, minimizeApp: cap.minimizeApp } }))
vi.mock('@capacitor/haptics', () => ({
  Haptics: { impact: cap.impact, notification: cap.notification },
  ImpactStyle: { Light: 'LIGHT' }, NotificationType: { Success: 'SUCCESS', Warning: 'WARNING', Error: 'ERROR' },
}))
vi.mock('@capacitor/keyboard', () => ({ Keyboard: { addListener: (n: string, f: () => void) => { cap.listeners[n] = f } } }))
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: cap.hide } }))
vi.mock('@capacitor/core', () => ({ SystemBars: { setStyle: cap.setStyle }, SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT' } }))

import { haptic, setupNative } from './native.ts'

const root = document.documentElement
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))
const onPhone = (platform = 'android') => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform } }

beforeEach(() => { vi.clearAllMocks(); for (const k of Object.keys(cap.listeners)) delete cap.listeners[k] })
afterEach(() => {
  delete window.Capacitor; delete window.magazinDesktop
  for (const a of ['data-platform', 'data-standalone', 'data-keyboard', 'data-theme']) root.removeAttribute(a)
  document.body.innerHTML = ''
})

describe('setupNative', () => {
  test('in a browser tab it does nothing', () => {
    setupNative()
    expect(root.hasAttribute('data-platform')).toBe(false)
    expect(cap.setStyle).not.toHaveBeenCalled()
    expect(cap.listeners.backButton).toBeUndefined()
  })

  test('in the desktop app it only marks the platform', () => {
    window.magazinDesktop = { platform: 'linux', version: async () => '1.0.0' }
    setupNative()
    expect(root.getAttribute('data-platform')).toBe('desktop')
    expect(root.hasAttribute('data-standalone')).toBe(true)
    expect(cap.listeners.backButton).toBeUndefined()
  })

  test('on a phone: platform hooks, the status bar follows dark mode, the keyboard flag, the splash goes', async () => {
    onPhone('ios')
    setupNative()
    expect(root.getAttribute('data-platform')).toBe('ios')
    expect(root.hasAttribute('data-standalone')).toBe(true)
    expect(cap.setStyle).toHaveBeenLastCalledWith({ style: 'LIGHT' })
    root.setAttribute('data-theme', 'dark')
    await vi.waitFor(() => expect(cap.setStyle).toHaveBeenLastCalledWith({ style: 'DARK' }))
    cap.listeners.keyboardWillShow()
    expect(root.hasAttribute('data-keyboard')).toBe(true)
    cap.listeners.keyboardWillHide()
    expect(root.hasAttribute('data-keyboard')).toBe(false)
    await frame(); await frame()
    expect(cap.hide).toHaveBeenCalledWith({ fadeOutDuration: 200 })
  })
})

describe('Android back button', () => {
  test('closes the top-most sheet first', () => {
    onPhone()
    setupNative()
    document.body.innerHTML = '<div class="drw-back"></div><div class="modal-bg"></div>'
    const [drawer, modal] = [...document.querySelectorAll<HTMLElement>('.drw-back, .modal-bg')]
    const clicks: string[] = []
    drawer.onclick = () => clicks.push('drawer')
    modal.onclick = () => { clicks.push('modal'); modal.remove() }
    cap.listeners.backButton()
    expect(clicks).toEqual(['modal'])
    cap.listeners.backButton()
    expect(clicks).toEqual(['modal', 'drawer'])
    expect(cap.minimizeApp).not.toHaveBeenCalled()
  })

  test('something that closes on Escape is closed; with nothing open the app goes to the background', async () => {
    onPhone()
    setupNative()
    document.body.innerHTML = '<div class="tour">tour</div>'
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') document.querySelector('.tour')?.remove() }
    window.addEventListener('keydown', onEsc)
    cap.listeners.backButton()
    await frame()
    expect(document.querySelector('.tour')).toBeNull()
    expect(cap.minimizeApp).not.toHaveBeenCalled()
    cap.listeners.backButton()
    await frame()
    expect(cap.minimizeApp).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', onEsc)
  })
})

describe('haptic', () => {
  test('a light tap or a success / warning / error buzz on a phone; nothing on the web', () => {
    haptic('ok')
    expect(cap.notification).not.toHaveBeenCalled()
    onPhone()
    haptic()
    expect(cap.impact).toHaveBeenCalledWith({ style: 'LIGHT' })
    haptic('ok'); haptic('warn'); haptic('danger')
    expect(cap.notification.mock.calls.map((c) => (c as unknown as [{ type: string }])[0].type)).toEqual(['SUCCESS', 'WARNING', 'ERROR'])
  })
})
