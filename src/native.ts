// native.ts — setup that only applies inside the Capacitor phone app.

import { isNative, isStandalone, nativePlatform } from './platform.ts'

export function setupNative() {
  const root = document.documentElement
  // CSS hooks: [data-standalone] for installed/native chrome, [data-platform] per OS.
  if (isStandalone()) root.setAttribute('data-standalone', '')
  if (isNative()) root.setAttribute('data-platform', nativePlatform())
}
