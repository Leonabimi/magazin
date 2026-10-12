---
name: magazin-schema
description: Change the Magazin SQLite data model — add a column or table, migrate existing databases, expose it through the API and app adapters, seed it in the demo. Use when a task needs a new field, table, index or stored value in backend/src/schema.sql or db.ts.
---

# Changing the data model

See the table first, not the whole schema:

```sh
node scripts/mz.mjs tables
node scripts/mz.mjs table products     # CREATE TABLE block + its addColumn lines
```

## Add a column (both places, or existing databases break)

1. `backend/src/schema.sql`: add it to the table's `CREATE TABLE` (new databases).
2. `backend/src/db.ts` → `migrate()`: append, with a one-line comment naming the feature:
   ```ts
   // <Feature> (<module>.ts): what it holds
   addColumn('products', 'my_col', 'REAL NOT NULL DEFAULT 0')
   ```
   `ALTER TABLE ADD COLUMN` rules: a `NOT NULL` column needs a constant `DEFAULT`; no `UNIQUE`/`PRIMARY KEY`.
   Never change an existing column's meaning; add a new one.
3. Expose it: the route's SELECT / row shape (`backend/src/routes/<area>.ts`) and,
   if the app shows it, the adapter in `src/api.ts` (`adaptProduct`, `adaptBusiness`,
   `adaptOrder`; find with `Grep "function adapt" src/api.ts`). 0/1 flags → `jsonBools(row, [...])`.
4. Demo data: set it in `backend/src/demo-kosovo.ts` if the demo should show it.
5. Shops must not see internal columns (cost, supplier, notes): check the shop branch of the GET.

## Add a table

- `CREATE TABLE IF NOT EXISTS` in `schema.sql`, with `workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE`
  and `id TEXT PRIMARY KEY` (`uid()`), plus an index starting with `workspace_id`.
- `migrate()` runs `schema.sql` on every start, so a new table needs nothing in `db.ts`.
- Append-only logs (like `fiscal_journal`) get triggers that refuse UPDATE/DELETE.
- Add a row to the data-model table in `ARCHITECTURE.md` §2.3.
- Account deletion (`routes/auth.ts`, `account.test.ts`) must still remove a workspace's rows: cascade covers it if you reference `workspaces`.

## Invariants the data must keep (`ARCHITECTURE.md` §4)

- Stock: `reserved` = sum of open order quantities; every `on_hand`/`reserved` change writes `inventory_movements` in the same `tx()`.
- `businesses.balance` = open invoice totals − payments − credited returns.
- Order lines freeze `unit_price`, `vat_rate`, `list_price`; prices are VAT-inclusive.
- Codes and document numbers come from `counters` (`nextSeq`) inside the issuing transaction.

## Inspect a local database

```sh
cd backend
npm run db:tables
npm run db:query "SELECT id, name, on_hand, reserved FROM products LIMIT 5"
```

Tests use their own file (`backend/data/magazin-test.db`), reset by `test/fixture.ts`.
If the fixture should hold the new value, set it there too and keep the Spanish workspace working.

Test the migration path: a test that reads the new field through the API is
enough (the test DB is migrated on open). Then `magazin-verify`.
