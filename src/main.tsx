// main.tsx — bootstrap: global styles, then mount <App>.

import { createRoot } from 'react-dom/client'

// Styles — order mirrors the original index.html so later sheets override earlier ones.
import './styles/styles.css'
import './styles/styles-modern.css'
import './styles/styles-portal.css'
import './styles/styles-roles.css'
import './styles/styles-v2.css'
import './styles/styles-v3.css'
import './styles/styles-client.css'
import './styles/styles-emp.css'
import './styles/styles-portal-v2.css'
import './styles/styles-modules.css'
import './styles/styles-client-v3.css'
import './styles/styles-improvements.css'
import './styles/styles-brand.css'
import './styles/styles-refresh.css'
import './styles/styles-responsive.css'

import { App } from './prototype/app.tsx'
import { ToastHost } from './prototype/improvements.tsx'
import { ErrorBoundary, OfflineBanner, PullToRefresh } from './prototype/app-chrome.tsx'
import { registerPWA } from './pwa.ts'
import { setupNative } from './native.ts'
import { startOutbox } from './prototype/outbox.ts'
import { startVanQueue } from './prototype/van-queue.ts'
import { startErrorReporting } from './prototype/error-report.ts'

startErrorReporting()
registerPWA()
setupNative()
startOutbox()
startVanQueue()

createRoot(document.getElementById('root')).render(<><OfflineBanner /><PullToRefresh /><ErrorBoundary><App /></ErrorBoundary><ToastHost /></>)
