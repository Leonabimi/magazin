// native-push.ts — notifications while the phone app is closed (the server
// side is backend/src/push.ts). Only in the Android / iOS app, and only when
// the server says it can reach that platform (GET /me → push), so a server
// without Firebase / APNs keys never triggers a permission prompt.
//
// Tapping a notification opens the app on that order: 'mz:open-order' carries
// the order code (ORD-…), and the portals open it once their data has loaded.

import * as React from 'react'
import { registerPlugin } from '@capacitor/core'
import api from './api.ts'
import { mzApp } from './prototype/runtime.ts'
import { isNative, nativePlatform } from './platform.ts'
import { lang, t } from './i18n.ts'

const TOKEN_KEY = 'mz_push_token'
const PushSetup = registerPlugin<{ available(): Promise<{ value: boolean }> }>('MagazinPushSetup')
let listening = false

/** The order a tapped notification asked for, until a screen has it loaded and opens it. */
let pendingOrder: string | null = null

/** Opens an order by its code on the screen that lists orders, as soon as that screen has it
 *  (a tapped notification, an order picked in the command palette). */
export function openOrder(code: string) {
  pendingOrder = code
  window.dispatchEvent(new CustomEvent('mz:open-order', { detail: code }))
}

/** Opens the order from a tapped notification as soon as `orders` contains it. */
export function useOrderFromPush(orders: { id: string }[], open: (o: any) => void) {
  React.useEffect(() => {
    const tryOpen = () => {
      const o = pendingOrder && orders.find(x => x.id === pendingOrder)
      if (o) { pendingOrder = null; open(o) }
    }
    tryOpen()
    window.addEventListener('mz:open-order', tryOpen)
    return () => window.removeEventListener('mz:open-order', tryOpen)
  }, [orders, open])
}

export async function setupPush(user: { live?: boolean; push?: string[] } | null) {
  const platform = nativePlatform()
  if (!isNative() || !user?.live || !user.push?.includes(platform)) return
  try {
    // An Android build without google-services.json can't use Firebase (register() would crash).
    if (platform === 'android' && !(await PushSetup.available().catch(() => ({ value: false }))).value) return
    const { PushNotifications } = await import('@capacitor/push-notifications')
    let perm = await PushNotifications.checkPermissions()
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions()
    if (perm.receive !== 'granted') return
    if (platform === 'android') {
      // The server sends to this channel; importance 4 = sound and heads-up banner.
      await PushNotifications.createChannel({ id: 'orders', name: t('Orders'), description: t('New work and delivery updates'), importance: 4, visibility: 1, vibration: true })
    }
    if (!listening) {
      listening = true
      await PushNotifications.addListener('registration', ({ value }) => {
        try { localStorage.setItem(TOKEN_KEY, value) } catch { /* storage unavailable */ }
        api.registerPush(value, platform, lang).catch(() => {})
      })
      await PushNotifications.addListener('registrationError', (e) => console.warn('push registration failed', e.error))
      await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
        const code = notification.data?.code
        if (!code) return
        openOrder(code)
        mzApp.current?.reload?.()   // the order may be newer than the last sync
      })
    }
    await PushNotifications.register()
  } catch (e) {
    console.warn('push setup failed', e)
  }
}

/** Signing out: this phone stops getting that person's notifications. Call while still signed in. */
export async function forgetPush() {
  let token: string | null = null
  try { token = localStorage.getItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY) } catch { /* storage unavailable */ }
  if (token) await api.forgetPush(token).catch(() => {})
}
