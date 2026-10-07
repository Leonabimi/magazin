// Runs before any prototype module. The handoff bundle's JSX files expect
// `React`, `ReactDOM`, and a few other symbols on `window`, the same way they
// did when loaded via <script type="text/babel"> + UMD React.

import * as React from 'react'
import { createRoot } from 'react-dom/client'

window.React = React
window.ReactDOM = { createRoot }

// The prototype's tweaks-panel.jsx posts iframe messages to a non-existent
// host parent. Stub it so it doesn't throw.
if (window.parent === window) {
  // already top-level; postMessage is a no-op to self — fine
}

// The AI assistant calls window.claude.complete(); provide a graceful fallback
// so it doesn't reject when running standalone.
if (!window.claude) {
  window.claude = {
    complete: async () =>
      'Demo mode — connect a real LLM endpoint to enable AI replies.',
  }
}
