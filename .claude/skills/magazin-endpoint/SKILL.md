---
name: magazin-endpoint
description: Add or change a Magazin API endpoint (Fastify, backend/src) end to end — guard, tenancy, transaction, events, error codes, client method in src/api.ts, API test with role and tenant refusals, docs. Use for any backend/server/route/endpoint work in this repo.
---

# Adding or changing an endpoint

Look first: `node scripts/mz.mjs routes <area>` and `node scripts/mz.mjs api <area>`.
Copy the shape of a small area: `routes/cash.ts` + `cash.ts` + `test/cash.test.ts`
(or `routes/returns.ts`). Don't open `routes/orders.ts` unless you change orders.

## 1. Domain function — `backend/src/<area>.ts`

Logic and SQL live here; the route only parses and guards.

```ts
// <area>.ts — what it is (docs-check requires this header line)
import type { Actor } from './types.ts'          // keep the .ts extension
import { db } from './db.ts'
import { badRequest, notFound, unprocessable, money, uid, nowIso } from './util.ts'
import { logActivity } from './events.ts'

export function doThing(auth: Actor, id: string, input: unknown) {
  const row = db.prepare('SELECT * FROM things WHERE id = ? AND workspace_id = ?').get(id, auth.workspaceId)
  if (!row) throw notFound()                      // another tenant's id → 404, never 403
  ...
  logActivity(auth, { kind: 'thing.done', message: `Thing ${row.code} done` })   // English; see i18n below
}
```

## 2. Route — `backend/src/routes/<area>.ts`

```ts
app.post<{ Params: IdParams; Body: JsonBody }>('/things/:id/do', { preHandler: requirePerm('ord.approve') }, async (req) => {
  tx(() => doThing(req.auth, req.params.id, req.body ?? {}))
  return { thing: getThing(req.auth.workspaceId, req.params.id) }
})
```

- Add the endpoint to the comment block at the top of the route file.
- New route file → register it in `backend/src/app.ts` (`await app.register(...)`, ~line 170).
- Guard: `requirePerm('<id>')` (`node scripts/mz.mjs perm` lists ids and roles), or `requireStaff` / `requireAuth`.
  `requirePerm('a', 'b')` passes with **any one** of them, not all; the Owner passes every check.
- **A permission guard does not keep shops out.** Shop logins hold `inv.view`, `ord.view`,
  `ord.create`, so most staff GETs let them through (`mz.mjs routes` marks these `shop`).
  In the handler either refuse them (`if (req.auth.memberType === 'client_user') throw notFound()`)
  or pin them: `business_id = req.auth.businessId`. By id, do it in a `load(req)` helper that
  404s another workspace's **and** another shop's row, like `loadOrder` (`routes/orders.ts`)
  or `load` (`routes/standing.ts`).
- Money is for `fin.view` (`seesMoney` in `auth.ts`): Warehouse and Drivers get no `cost_price` and no
  shop `credit_limit`/`balance`/`payment_terms_days`/`credit`/`notes`; a new endpoint returning them
  fails `staff-scope.test.ts` — add it to that test's URL list.
- Shops never get `cost_price`, `supplier` or the supplier's notes: shape rows with the
  existing `outProduct(row, forShop)` (`routes/products.ts`), `outInvoice`, `outMember`.
- Soft-deleted tables: `products`, `businesses`, `purchase_invoices` → add `deleted_at IS NULL`.
- A fixed path next to `/:id` (`/products/low-stock`) is fine: Fastify matches static segments first.
- Dates: "today" is the workspace's day: `localToday(new Date(), countryOf(wsId).timeZone)` (`delivery.ts`, `countries.ts`), never `new Date()` UTC.
- Money: `money(n)` to round; prices are VAT-inclusive.

## 3. Rules that bite

- More than one row written → inside `tx(() => …)`.
- `on_hand` / `reserved` changed → also insert `inventory_movements` (same tx).
- Order changed → `orderEvent(orderId, auth, { kind, fromStage, toStage })` (also sends push).
- Stage change → `assertStage` first (`422 WRONG_STAGE`).
- Invoices: never UPDATE an issued one; corrections are credit notes via `fiscal-docs.ts`.
- Errors: `badRequest(msg)`, `notFound()`, `conflict('CODE', msg)`, `unprocessable('CODE', msg)`.
  Codes are API: reuse existing ones (`node scripts/mz.mjs code <CODE>`), never rename.
- No `enum` / `namespace` (Node strips types; only erasable TS).

## 4. Client — `src/api.ts`

Add a typed method next to its area (find it with `mz.mjs api <area>`); do not Read the whole file:

```ts
async doThing(id: string, note?: string): Promise<Thing> { return (await this.post(`/things/${id}/do`, { note })).thing },
```

Screens call it, then `mzApp.current?.reload()`.

## 5. Albanian for what the server says

- Error messages a screen shows (`toast(t(ex.message))`) need an entry:
  `node scripts/mz.mjs i18n-add '{"exact server message":"…"}'`.
- A new `logActivity` sentence needs a regex in `SQ_ACTIVITY` (top of `src/i18n-sq.ts`, Read lines 1–75 only).

## 6. Test — `backend/test/<area>.test.ts`

Copy the header (helpers `api`, `login`, `reseed`) from `backend/test/cash.test.ts` lines 1–30.
Fixture logins (password `demo1234`): owner `owner@leon.es`, manager `marta@leon.es`,
finance `nuria@leon.es`, warehouse `sergi@leon.es`, driver `andreu@leon.es`,
shop `orders@barcremat.com` (portal `client`; staff use portal `staff`).

Each new endpoint gets: the happy path; the stock/money effect read back
(from `db` or a GET); a refused role (403); another shop/workspace (404 —
see `tenancy.test.ts` for a second workspace). When `mz.mjs routes` marks it
`shop`, also test a shop login (404 or only its own rows).

Set up state directly when the API has no way to (`db.prepare('UPDATE products SET par_level = ? …')`),
then assert through the API. A new file of ~40 lines with two tests runs in about 3 s.

Run just that file: `cd backend && npx vitest run test/<area>.test.ts` (Node ≥ 24).

## 7. Docs (same change)

- `backend/README.md`: one line for a new file and the endpoint.
- `ARCHITECTURE.md`: new table/invariant/flow (grep the section, edit in place).
- `docs/APP-GUIDE.md` if a person sees new behavior.

Finish with `magazin-verify`.
