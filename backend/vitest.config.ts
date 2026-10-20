import { defineConfig } from 'vitest/config'

// The suites run the real app in-process against their own SQLite file
// (gitignored under data/), so `npm test` never touches the dev database and
// needs no running server. Files share that DB, so they run one at a time.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    fileParallelism: false,
    // Each file's setup re-seeds the database and signs several people in
    // (Argon2 is slow on purpose); a busy laptop or CI runner needs the room.
    hookTimeout: 60_000,
    testTimeout: 30_000,
    env: {
      DATABASE_PATH: new URL('./data/magazin-test.db', import.meta.url).pathname,
      JWT_SECRET: 'vitest-only-signing-key-not-for-any-real-deployment',
      LOG_LEVEL: 'silent',
      // Switched parts (src/features.ts) are on in tests; van.test.ts also tries one off.
      VAN_SALES: 'on',
    },
    // npm run test:coverage. Command-line scripts (seeders, create-owner…) are
    // run by hand, not by the API, so they don't count. CI fails below these.
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts', 'src/migrate.ts', 'src/seed.ts', 'src/demo-kosovo.ts', 'src/create-owner.ts', 'src/reset-password.ts', 'src/db-view.ts', 'src/db-check.ts', 'src/routes/db-viewer.ts'],
      thresholds: { lines: 85, statements: 80, functions: 82, branches: 70 },
    },
  },
})
