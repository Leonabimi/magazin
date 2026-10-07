// platform.ts — what the app is running inside: a browser tab, an installed
// PWA, or the Capacitor native shell (Android / iOS).

interface CapacitorGlobal { isNativePlatform?: () => boolean; getPlatform?: () => string }
declare global { interface Window { Capacitor?: CapacitorGlobal } }

export const isNative = (): boolean => !!window.Capacitor?.isNativePlatform?.()
export const nativePlatform = (): string => window.Capacitor?.getPlatform?.() || 'web'
export const isStandalone = (): boolean =>
  isNative() || window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
