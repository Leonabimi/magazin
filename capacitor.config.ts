// capacitor.config.ts — the native Android / iOS shell around the web app.
// Build: `npm run app:sync` (web build + copy into the native projects),
// then open android/ in Android Studio or ios/ in Xcode — see docs/MOBILE.md.
import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.magazin.distribution',
  appName: 'Magazin',
  webDir: 'dist',
  backgroundColor: '#131A35',
  server: {
    androidScheme: 'https',
    // Lets a test phone reach a dev server over plain http on the LAN.
    // Production servers should be https; this flag is harmless there.
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
  ios: {
    contentInset: 'never',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,           // hidden by the app once the first screen is drawn
      launchShowDuration: 3000,
      backgroundColor: '#131A35',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    // Edge-to-edge: the web view runs under the status/navigation bars and
    // the CSS pads with env(safe-area-inset-*), as on iPhone.
    SystemBars: {
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      style: 'LIGHT',
    },
    // Notifications that arrive while the app is open still show (iOS).
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
  },
}

export default config
