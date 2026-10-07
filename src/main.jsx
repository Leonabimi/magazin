// Bootstrap the Magazin prototype.
// The handoff-bundle JSX files are written against `window.React` / `window.ReactDOM`
// and use Object.assign(window, …) to expose their exports. setup-globals.js
// installs those globals BEFORE any prototype module loads (static imports
// resolve depth-first, in source order).

import './setup-globals.js'
import './api.js'             // installs window.api (live backend client)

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

// Prototype modules — order must match the original index.html script tags.
// Each module installs its symbols on `window`, so later modules can use them.
import './prototype/tweaks-panel.jsx'
import './prototype/data.jsx'
import './prototype/ui.jsx'
import './prototype/screens/shared.jsx'
import './prototype/screens/login.jsx'
import './prototype/screens/client-dashboard.jsx'
import './prototype/screens/client-catalog.jsx'
import './prototype/screens/client-portal.jsx'
import './prototype/screens/employee-shell.jsx'
import './prototype/screens/order-detail.jsx'
import './prototype/screens/employees.jsx'
import './prototype/screens/businesses.jsx'
import './prototype/screens/dashboard.jsx'
import './prototype/screens/orders.jsx'
import './prototype/screens/inventory.jsx'
import './prototype/screens/deliveries.jsx'
import './prototype/screens/clients.jsx'
import './prototype/screens/invoices.jsx'
import './prototype/screens/analytics.jsx'
import './prototype/screens/permissions.jsx'
import './prototype/screens/demo-tour.jsx'
import './prototype/improvements.jsx'
import './prototype/app.jsx'
