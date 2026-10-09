import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// VITE_API_URL points the client at the backend (default http://localhost:3001).
// A /api proxy is also provided for same-origin setups.
export default defineConfig({
  // React Compiler (stable Babel build): automatic memoization at build time.
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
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
      thresholds: { lines: 55, statements: 50, functions: 40, branches: 40 },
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
