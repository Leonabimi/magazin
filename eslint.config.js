import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '**/node_modules', 'e2e/report', 'e2e/test-results', 'android', 'ios', 'desktop/web', 'desktop/release', 'coverage', 'backend/coverage']),

  // Frontend (browser) — full strictness, including the react-hooks rule set
  // (which carries the React Compiler's rules-of-react checks).
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: { globals: globals.browser },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      // Migration stage (see tsconfig.json): props/rows are still loosely typed.
      '@typescript-eslint/no-explicit-any': 'off',
      // `t` is the translator from i18n.ts. A local `t` (a loop variable, a
      // timer) silently replaces it, and t("…") then crashes at runtime.
      'no-restricted-syntax': ['error',
        { selector: 'VariableDeclarator > Identifier.id[name="t"]', message: '`t` is the translator (i18n.ts) — use another name.' },
        { selector: ':function > Identifier.params[name="t"]', message: '`t` is the translator (i18n.ts) — use another name.' },
      ],
    },
  },

  // Node side: e2e/Playwright and config files.
  {
    files: ['e2e/**/*.js', '*.config.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },

  // Backend (TypeScript). Type checking itself is `npm run typecheck` (tsc 7)
  // in backend/; here typescript-eslint only needs to parse the syntax.
  {
    files: ['backend/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    // Playwright page.evaluate() callbacks run in the browser.
    files: ['e2e/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },

  // Unused function parameters / destructured props and empty catch blocks are
  // idiomatic here (handlers with fixed signatures, best-effort fallbacks).
  {
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
])
