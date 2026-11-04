import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { contentSecurityPolicy } from './src/server-policy.ts'

// The Content-Security-Policy of every build (web, phones, desktop): a <meta>
// tag right after the charset (src/server-policy.ts says what it allows). Builds
// only: the dev server's React Fast Refresh runs an inline script that the
// policy would block. MZ_DEV_HTTP=1 (npm run app:build:dev) also lets the app
// reach plain-http servers on the local network.
const CHARSET = '<meta charset="utf-8" />'
const csp = {
  name: 'magazin-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'pre',
    handler(html) {
      if (!html.includes(CHARSET)) throw new Error(`index.html needs ${CHARSET} for the Content-Security-Policy to follow`)
      const policy = contentSecurityPolicy({ devHttp: process.env.MZ_DEV_HTTP === '1' })
      return html.replace(CHARSET, `${CHARSET}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`)
    },
  },
}

// VITE_API_URL points the client at the backend (default http://localhost:3001).
// A /api proxy is also provided for same-origin setups.
export default defineConfig({
  // React Compiler (stable Babel build): automatic memoization at build time.
  // MZ_NO_COMPILER=1 leaves it out, to measure the branches of the code as written
  // (its memo checks would count as branches too): npm run flow:coverage.
  plugins: [react(), ...(process.env.MZ_NO_COMPILER === '1' ? [] : [babel({ presets: [reactCompilerPreset()] })]), csp],
  // App unit and component tests: npm test (vitest). Logic modules run in
  // node; screen tests opt into a browser DOM with `// @vitest-environment jsdom`.
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Screens load lazily; on a busy laptop or CI runner that takes a while.
    testTimeout: 30_000,
    // npm run test:coverage; CI fails below these. Raise them as tests grow.
    coverage: {
      include: ['src/**/*.{ts,tsx}'], exclude: ['src/**/*.test.*', 'src/i18n-sq.ts', 'src/main.tsx'],
      thresholds: { lines: 94, statements: 90, functions: 83, branches: 85 },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL || 'http://localhost:3001',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
})
