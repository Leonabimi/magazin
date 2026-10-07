import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),

  // Real ES modules (entry, globals shim, API client) — full strictness,
  // including the react-hooks and react-refresh rule sets.
  {
    files: ['**/*.{js,jsx}'],
    ignores: ['src/prototype/**', '*.config.js'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },

  // Handoff-bundle prototype: each module installs/consumes symbols on `window`
  // (React, Icon, STAGES, …) rather than importing them, and exposes components
  // via Object.assign(window, …). It was authored against <script type=text/babel>
  // semantics, so the module-oriented rules (no-undef / no-unused-vars / the
  // react-hooks & react-refresh rule sets) don't model it — lint it with the
  // base recommended rules only.
  {
    files: ['src/prototype/**/*.{js,jsx}'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: { ...globals.browser, React: 'readonly', ReactDOM: 'readonly' },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-empty': 'off',
    },
  },

  // Node-side config files.
  {
    files: ['*.config.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
])
