---
name: magazin-navigate
description: Find code in the Magazin repo without reading whole files. Use at the start of any Magazin task, or whenever you need to locate an endpoint, client method, table, permission, error code, screen or Albanian text. Lists the big files to never read whole and the lookup commands that replace them.
---

# Finding things in Magazin cheaply

`CLAUDE.md` is already in your context: don't re-read it. Read
`ARCHITECTURE.md` by section only (`grep -n "^##" ARCHITECTURE.md`, then Read
with offset/limit). The same goes for `docs/APP-GUIDE.md`.

## Never read these whole

| File | Size | Instead |
|---|---|---|
| `src/i18n-sq.ts` | ~100 KB | `node scripts/mz.mjs i18n "<text>"`, `i18n-add` |
| `src/prototype/app.tsx` | ~57 KB | `mz.mjs outline`, then Read the range |
| `src/api.ts` | ~40 KB | `node scripts/mz.mjs api <word>` |
| `src/prototype/screens/employee-shell.tsx`, `order-detail.tsx`, `client-portal.tsx`, `invoices.tsx`, `products.tsx` | 30–42 KB | `outline`, Grep |
| `backend/src/routes/orders.ts` | ~32 KB | `mz.mjs routes orders`, then Read ±40 lines |
| `backend/src/schema.sql` | ~24 KB | `node scripts/mz.mjs table <name>` |
| `backend/test/api.test.ts`, `fixture.ts` | 17–31 KB | copy helpers from a small test (`cash.test.ts`) |
| `src/styles/*.css` | 20–46 KB each | Grep the class name |
| `package-lock.json`, `docs/promo/*.mp4`, `e2e/report/` | huge | never |

## Lookups (`scripts/mz.mjs`, no install needed)

```sh
node scripts/mz.mjs routes [text]      # METHOD path guard shop file:line; "shop" = a shop login passes the guard
node scripts/mz.mjs api [text]         # client methods in src/api.ts with their path
node scripts/mz.mjs tables             # every table + line
node scripts/mz.mjs table orders       # its CREATE TABLE + addColumn lines in db.ts
node scripts/mz.mjs perm [ord.approve] # roles that have it + routes that need it
node scripts/mz.mjs code WRONG_STAGE   # where the server throws it and the app reads it
node scripts/mz.mjs outline <file>     # top-level declarations, routes, describe/test with line numbers
node scripts/mz.mjs find linePriceFor  # where a function/const/type/component is defined
node scripts/mz.mjs tests cash         # the test files for a module, as ready-to-run commands
node scripts/mz.mjs big                # the largest files right now (the table above, kept current)
node scripts/mz.mjs i18n "Hand over"   # Albanian entries matching text
```

Then Read only the lines it points at (`offset`/`limit`).

## Where a feature lives

Each area is one file per layer, named alike:

| Layer | Path |
|---|---|
| domain logic (server) | `backend/src/<area>.ts` (cash, returns, empties, promotions, shop-prices, statement, fiscal-docs…) |
| HTTP routes | `backend/src/routes/<area>.ts`; first lines list its endpoints |
| API tests | `backend/test/<area>.test.ts` |
| client method | `src/api.ts` (`mz.mjs api <area>`) |
| screen | `src/prototype/screens/<area>.tsx`, test beside it |
| app logic copy | `src/prototype/<area>.ts` (promotions, shop-prices are byte-identical copies of the server's) |

Every source file's first line is `// <file> — what it is`; `head -5 <file>`
tells you what it does and often lists its endpoints. File maps:
`src/README.md`, `backend/README.md` (Grep them for a word, don't read whole).

Shells: Owner routes are `route === "<id>"` in `app.tsx` (~line 413); Staff
tabs are in `screens/employee-shell.tsx`; Shop portal in
`screens/client-portal.tsx`.

## Token rules

- Grep with `output_mode: "content"` and `-n` and a `glob`, not `files_with_matches` then Read.
- One targeted Read of 80 lines beats a full-file Read of 900.
- Don't spawn an Explore agent for something one `mz.mjs` or Grep call answers.
- Run tests for the file you changed, not the whole suite, until the end (see `magazin-verify`).
- Pipe long command output through `tail -30` or `grep -E "FAIL|Error|✗"`.
