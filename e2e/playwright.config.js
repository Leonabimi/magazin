import { defineConfig } from '@playwright/test'

// The Magazin UI is a fixed 1440px desktop layout (see index.html viewport).
export default defineConfig({
  testDir: '.',
  // flow/ is the full-flow run, with its own servers and config (flow.config.js).
  testIgnore: ['flow/**'],
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'report/html' }]],
  globalSetup: './global-setup.js',
  outputDir: 'report/artifacts',
  use: {
    baseURL: process.env.WEB_URL || 'http://localhost:5173',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: { args: ['--no-sandbox'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
