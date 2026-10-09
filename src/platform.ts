// platform.ts — what the app is running inside: a browser tab, an installed
// PWA, the Capacitor native shell (Android / iOS), or the desktop app
// (Electron — Windows, macOS, Linux; see desktop/).

interface CapacitorGlobal { isNativePlatform?: () => boolean; getPlatform?: () => string }
interface DesktopGlobal { platform: string; version: () => Promise<string>; focus?: () => void; setBadge?: (count: number) => void }
declare global { interface Window { Capacitor?: CapacitorGlobal; magazinDesktop?: DesktopGlobal } }

export const isNative = (): boolean => !!window.Capacitor?.isNativePlatform?.()
export const nativePlatform = (): string => window.Capacitor?.getPlatform?.() || 'web'
export const isDesktop = (): boolean => !!window.magazinDesktop
/** A packaged app (phone or desktop): no same-origin server, so it asks for one. */
export const isApp = (): boolean => isNative() || isDesktop()
export const isStandalone = (): boolean =>
  isApp() || window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** Label for the shortcut modifier: ⌘ on Apple devices, Ctrl elsewhere. */
export const modKey = (): string => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl ')
