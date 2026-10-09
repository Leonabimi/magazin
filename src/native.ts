// native.ts — setup that only applies inside the Capacitor phone app:
// splash screen, status bar, Android back button, keyboard and haptics.

import { App } from '@capacitor/app'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Keyboard } from '@capacitor/keyboard'
import { SplashScreen } from '@capacitor/splash-screen'
import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import { isDesktop, isNative, isStandalone, nativePlatform } from './platform.ts'

// Backdrops that close their sheet/modal/drawer when tapped, top-most last in the DOM.
// The product tour isn't listed: its backdrop pauses, so back reaches it as Escape (close).
const DISMISS = '.modal-bg, .drw-back, .cmd-back, .nav-scrim'

/** Android back: close the top-most sheet or drawer; with nothing open, leave the app in the background. */
function handleBack() {
  const layers = document.querySelectorAll<HTMLElement>(DISMISS)
  const top = layers[layers.length - 1]
  if (top) { top.click(); return }
  const before = document.body.innerHTML.length
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  // Nothing reacted to Escape → there was nothing to close.
  requestAnimationFrame(() => { if (document.body.innerHTML.length === before) App.minimizeApp() })
}

/** Light tap for confirmations, warnings and errors (no-op on the web). */
export function haptic(kind: 'ok' | 'warn' | 'danger' | 'tap' = 'tap') {
  if (!isNative()) return
  if (kind === 'tap') Haptics.impact({ style: ImpactStyle.Light }).catch(() => {})
  else Haptics.notification({ type: kind === 'ok' ? NotificationType.Success : kind === 'warn' ? NotificationType.Warning : NotificationType.Error }).catch(() => {})
}

export function setupNative() {
  const root = document.documentElement
  // CSS hooks: [data-standalone] for installed/native chrome, [data-platform] per OS.
  if (isStandalone()) root.setAttribute('data-standalone', '')
  if (isDesktop()) { root.setAttribute('data-platform', 'desktop'); return }
  if (!isNative()) return
  root.setAttribute('data-platform', nativePlatform())

  // Status bar follows the theme: dark text on light screens, light text on dark.
  const syncBar = () => SystemBars.setStyle({ style: root.getAttribute('data-theme') === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {})
  syncBar()
  new MutationObserver(syncBar).observe(root, { attributes: true, attributeFilter: ['data-theme'] })

  App.addListener('backButton', handleBack)

  Keyboard.addListener('keyboardWillShow', () => root.setAttribute('data-keyboard', ''))
  Keyboard.addListener('keyboardWillHide', () => root.removeAttribute('data-keyboard'))

  // Hide the splash once the first screen has painted.
  requestAnimationFrame(() => requestAnimationFrame(() => SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {})))
}
