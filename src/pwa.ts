// pwa.ts — service-worker registration, "new version" prompt and the install
// prompt for the web app. The native (Capacitor) app ships its files inside
// the package, so none of this runs there.

import { isApp, isStandalone } from './platform.ts'
import { toast } from './prototype/runtime.ts'
import { t } from './i18n.ts'

interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

/** Subscribe to install-availability changes; returns an unsubscribe fn. */
export function onInstallChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }

/** What install route this browser offers: a native prompt, iOS "Add to Home Screen", or nothing. */
export function installKind(): 'prompt' | 'ios' | null {
  if (isStandalone()) return null
  if (deferred) return 'prompt'
  const ua = navigator.userAgent
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1)
  return iOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua) ? 'ios' : null
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  const ev = deferred
  deferred = null; emit()
  await ev.prompt()
  return (await ev.userChoice).outcome === 'accepted'
}

export function registerPWA() {
  if (isApp()) return
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPromptEvent; emit() })
  window.addEventListener('appinstalled', () => { deferred = null; emit(); toast(t('Magazin is installed on this device'), { kind: 'ok' }) })

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js')
      const offerUpdate = (w: ServiceWorker) => toast(t('A new version of Magazin is ready'), {
        kind: 'info', ttl: 60000,
        action: { label: t('Reload'), fn: () => w.postMessage('SKIP_WAITING') },
      })
      if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting)
      reg.addEventListener('updatefound', () => {
        const w = reg.installing
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w)
        })
      })
      // Reload when an update takes over, not on the first visit: then the worker
      // only starts controlling a page that is already current (clients.claim),
      // and a reload would wipe what the person is typing, e.g. the sign-in form.
      let reloaded = false
      let hadController = !!navigator.serviceWorker.controller
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) { hadController = true; return }
        if (!reloaded) { reloaded = true; location.reload() }
      })
      // Installed apps can stay open for days — look for updates hourly.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    } catch { /* no service worker — the app still works online */ }
  })
}
