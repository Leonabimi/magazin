import { defineConfig } from 'vitest/config'

// The suites run the real app in-process against their own SQLite file
// (gitignored under data/), so `npm test` never touches the dev database and
// needs no running server. Files share that DB, so they run one at a time.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    fileParallelism: false,
    env: {
      DATABASE_PATH: new URL('./data/magazin-test.db', import.meta.url).pathname,
      JWT_SECRET: 'vitest-only-signing-key-not-for-any-real-deployment',
      LOG_LEVEL: 'silent',
    },
  },
})
