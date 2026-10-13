---
name: magazin-verify
description: Check a Magazin change cheaply and completely — run the narrowest test first, then the full CI gate (lint, typecheck, both suites with coverage, i18n-check, docs-check, build), with output trimmed to failures. Use before committing, when a check fails, or when CI is red.
---

# Verifying a change

Work from narrow to wide. Each step costs more time and output; don't run the
next one until the previous is green.

## 0. Setup

Cloud sessions: `.claude/hooks/session-start.sh` already installed both
`node_modules` and put Node 24 on PATH. Elsewhere:

```sh
node -v    # backend needs Node ≥ 24 (runs .ts directly); cloud fallback: export PATH="$HOME/.cache/node24/bin:$PATH"
[ -d node_modules ] || npm ci --no-audit --no-fund >/dev/null
[ -d backend/node_modules ] || (cd backend && npm ci --no-audit --no-fund >/dev/null)
```

**Never run two API test runs at once** (two terminals, a background run plus
a single file): every file re-seeds the same `backend/data/magazin-test.db`,
so both fail at random. The dev server (`magazin.db`) is safe alongside.

## 1. While working: only what you touched

`node scripts/mz.mjs tests <module>` prints the exact commands for the tests that cover it.

```sh
npx vitest run src/prototype/format.test.ts                 # one app file
npx vitest run src/prototype/screens/cash.test.tsx -t "hands it over"
cd backend && npx vitest run test/cash.test.ts              # one API file (re-seeds its own DB)
node scripts/i18n-check.mjs | tail -3                       # after any t("…")
node scripts/docs-check.mjs                                 # after adding/renaming a file or link
npx eslint src/prototype/screens/cash.tsx                   # one file
```

Changed `promotions.ts` or `shop-prices.ts`? Run both the backend test of
that name and the app test: the two copies must stay identical.

Changed a screen? Also `npx vitest run src/prototype/screens.smoke.test.tsx`.

## 2. Before committing: the CI gate (`.github/workflows/ci.yml`)

```sh
npm run lint 2>&1 | tail -20
npm run typecheck 2>&1 | tail -20
npm run test:coverage 2>&1 | grep -E "FAIL|✗|×|Tests |ERROR|threshold" | head -30
(cd backend && npx tsc -p . 2>&1 | tail -20)
(cd backend && npm run test:coverage 2>&1 | grep -E "FAIL|✗|×|Tests |ERROR|threshold" | head -30)
node scripts/i18n-check.mjs | tail -1      # "0 without Albanian"
node scripts/docs-check.mjs | tail -3      # "docs OK"
npm run build 2>&1 | tail -5
```

Run them one at a time and stop at the first failure; the output of a green
run isn't worth reading.

## 3. Layout changes only: the browser audit

Needs both servers running and the Kosovo demo data (`CLAUDE.md` → Commands: `npm run dev` in `backend/` and the root, `npm run demo:kosovo`):

```sh
cd e2e && ONLY=phone,tablet ROLES=owner WEB_URL=http://localhost:5173 node responsive-audit.mjs 2>&1 | tail -20
```

Expect 0 problems. Narrow with `ONLY` / `ROLES` to the screens you changed.

## Reading failures

| Symptom | Usual cause |
|---|---|
| `t is not a function` at runtime, or lint `` `t` is the translator `` | a local variable or parameter named `t` hides the translator |
| i18n-check lists a text | add it: `node scripts/mz.mjs i18n-add '{"…":"…"}'` |
| docs-check: "first line should be" | add `// <file> — what it is` as line 1 |
| docs-check: "not listed in …/README.md" | add the file's one-line entry to `src/README.md` / `backend/README.md` |
| coverage under threshold | add tests; never lower thresholds in `vite.config.js` / `backend/vitest.config.ts` |
| backend test: `no such column` | added to `schema.sql` but not `addColumn(...)` in `db.ts` (or the reverse) |
| backend: `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING` / syntax error on `enum` | non-erasable TS, or a missing `.ts` in an import |
| test passes alone, fails in suite | shared DB: call `reseed()` in `beforeAll` and `afterAll` |
| many API tests fail at once (`auth`, `catalog`… in `api.test.ts`) | another API test run was going at the same time; run again alone |
| docs-check: a skill "names … which doesn't exist" / "unknown command" | a skill points at a renamed file, `mz.mjs` command or npm script: fix the skill |
| typecheck fails only on `tsconfig.strict.json` | a file listed there must stay strict-clean |

## CI is red on a PR

Read only the failing job's log tail (GitHub MCP `get_job_logs` with
`tail_lines`), reproduce that one command locally, fix, re-run it, then the gate above.
