# Magazin API

Backend for **Magazin — Distribution OS**. Fastify + SQLite (via
`better-sqlite3`). No external services, no Docker — `npm install` then
`npm run seed` then `npm run dev` and the frontend goes live against it.

It implements exactly the contract the frontend's `src/api.js` calls, with the
row shapes its adapters (`adaptProduct` / `adaptBusiness` / `adaptOrder`) expect.

## Run

```sh
cd backend
npm install
npm run seed        # builds the "Leon Distribució SL" demo workspace
npm run dev         # API on http://localhost:3001  (auto-restarts on change)
```

The repo root's `.env` already points the client at it
(`VITE_API_URL=http://localhost:3001`). Start the frontend with `npm run dev`
from the repo root and sign in — the login screen falls back to offline seed
data only when the API is unreachable.

Scripts:

| Script | Does |
| --- | --- |
| `npm run dev` | start with `node --watch` |
| `npm start` | start once |
| `npm run migrate` | apply `src/schema.sql` |
| `npm run seed` | seed the demo workspace (idempotent — no-ops if it exists) |
| `npm run seed:reset` | wipe **all** data, then reseed |
| `npm test` | Vitest: API, tenant-isolation and password suites (no server needed) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run typecheck` | `tsc` (TypeScript 7) — strict type check, no emit |
| `npm run gen:rows` | regenerate `src/rows.gen.ts` (row types) after editing `schema.sql` |
| `npm run db:tables` | list every table + row count |
| `npm run db:dump <table> [n]` | print the newest n rows of a table |
| `npm run db:query "SELECT …"` | run any read-only SQL |
| `npm run db:watch [table] [sec]` | live view — refreshes as rows are added |

## Test

```sh
npm test              # Vitest — no running server needed
```

The suites build the real app in-process (`buildApp()` + `app.inject()`) against
their own database, `data/magazin-test.db`, so they never touch the dev data.

**`test/api.test.ts`** — 94 functional assertions: every endpoint, auth & signup, the
full order pipeline (place → approve → invoice → pick → assign → deliver, plus
cancel), stock reservation / shortage / idempotency, product & business & team
CRUD, invoice payments & voids, permission denials.

**`test/tenancy.test.ts`** — 40 assertions on the tenant boundary:

- two workspaces built from scratch; each sees only its own products,
  businesses, orders, invoices, team
- workspace A cannot GET / PATCH / DELETE / act on any of workspace B's
  resources by id — every attempt returns `404` (indistinguishable from "not
  found")
- A cannot place an order against B's business id (`400`), pay B's invoice
  (`404`), or import B's data by inviting a shared email
- a shared `Idempotency-Key` across workspaces yields two distinct orders
- **token security**: a token signed with the wrong secret, an `alg:none`
  token, a tampered signature, and garbage all return `401`; a removed member's
  still-unexpired token returns `401` on the next call (role/workspace/status
  are re-read from the DB every request, never trusted from the token)
- **within one workspace**: one client-portal account cannot see another
  client's orders or business, and no client account can read the workspace-wide
  activity feed, dispatch board, analytics, or team list (`403`)

## Inspect the database

It's a single SQLite file: `backend/data/magazin.db`.

**In the browser — open <http://localhost:3001/_db>** while the API is running.
A built-in viewer: click any table in the sidebar to page through its rows
(newest first), run read-only SQL (Ctrl+Enter), or tick **auto-refresh 2s** to
watch rows land as you use the app. Local-only by default (secret columns
redacted, writes rejected); disable with `DB_VIEWER=off`, expose on the LAN with
`DB_VIEWER=all`.

**Built-in CLI (no install):**

```sh
npm run db:tables                      # all tables + row counts
npm run db:dump orders 5               # newest 5 rows of a table
npm run db:query "SELECT code, stage, total FROM orders ORDER BY placed_at DESC LIMIT 10"
```

**Watch rows appear live** — run this, then click around the app; table counts
show `▲ +n` as they grow and the chosen table's newest rows scroll in:

```sh
npm run db:watch                       # defaults to activity_log, every 2s
npm run db:watch order_events 1        # watch a specific table, refresh every 1s
npm run db:watch order_lines
```

**GUI / CLI:**

- **DB Browser for SQLite** (free desktop app) — `File ▸ Open Database ▸ backend/data/magazin.db`
- **VS Code** — the *SQLite Viewer* or *SQLite* extension, then open the file
- **`sqlite3` CLI** — `sudo apt install sqlite3`, then `sqlite3 backend/data/magazin.db ".tables"`
- **TablePlus / DBeaver / Beekeeper Studio** — add a SQLite connection pointing at the file

The DB runs in WAL mode, so it's safe to read with another tool while the
server is running (you'll see `magazin.db-wal` / `-shm` sidecar files — that's
normal; don't delete them while the server is up).

## Demo credentials — password `demo1234` for everyone

| Portal | Email | Role |
| --- | --- | --- |
| Owner | `owner@leon.es` | workspace owner (all permissions) |
| Staff | `marta@leon.es` | manager — approves orders |
| Staff | `nuria@leon.es` | finance — issues invoices, records payments |
| Staff | `sergi@leon.es` | warehouse — picks orders |
| Staff | `andreu@leon.es` | driver — confirms delivery |
| Client | `orders@barcremat.com` | Bar Cremat — places & tracks orders |

Every seeded business also has a client login on its own contact email
(e.g. `rosa@xampanyet.cat`), same password.

## Order pipeline

`pending → approved → picking → delivery → delivered` (+ `cancelled`), one
endpoint per transition, each gated by permission:

| Transition | Endpoint | Permission | Side effects |
| --- | --- | --- | --- |
| place | `POST /orders` | `ord.create` | reserves stock atomically; 409 `STOCK_SHORTAGE` on any short line; honours `Idempotency-Key` |
| approve | `POST /orders/:id/approve` | `ord.approve` | — |
| invoice | `POST /orders/:id/invoice` | `fin.invoice` | creates the invoice, adds it to the customer's AR balance |
| pick | `POST /orders/:id/pick` | `inv.adjust` | decrements on-hand **and** reservation per line, writes stock movements |
| assign driver | `POST /orders/:id/assign-driver` | `log.assign` | stays at `delivery` |
| deliver | `POST /orders/:id/deliver` | `log.view` | records proof of delivery |
| cancel | `POST /orders/:id/cancel` | `ord.approve` | releases the reservation, voids any unpaid linked invoice |

## Endpoints

Auth: `POST /auth/signup`, `POST /auth/login`, `POST /auth/logout`, `GET /me`

Catalog: `GET/POST /products`, `GET/PATCH/DELETE /products/:id`,
`POST /products/:id/receive`

Businesses: `GET/POST /businesses`, `GET/PATCH/DELETE /businesses/:id`

Orders: `GET /orders`, `GET /orders/:id`, plus the transitions above

Team: `GET/POST /team`, `PATCH/DELETE /team/:id`

Finance: `GET /invoices`, `GET /invoices/:id`, `POST /invoices/:id/payments`,
`POST /invoices/:id/void`, `GET /receivables/aging`

Cross-cutting: `GET /activity`, `GET /deliveries`, `GET /roles`,
`GET /analytics/dashboard`, `GET /health`

## Model

- **Multi-tenant** — every row carries `workspace_id`. The JWT pins the caller
  to one workspace; **every** read and write filters by it, and any lookup of a
  resource by id also re-checks `workspace_id` (cross-tenant id access → `404`).
  Human codes (`ORD-…`, `C-…`, `INV-…`) and idempotency keys are
  workspace-scoped sequences, so they legitimately repeat across tenants without
  colliding. `POST /auth/signup` creates a fresh empty workspace. A user (by
  email) can hold memberships in several workspaces; each membership is a
  separate scope. The `/_db` browser is the one exception — a whole-file dev
  tool, so it's local-only and not registered when `NODE_ENV=production`.
- **Auth** — bcrypt password hashes; stateless JWT (`Authorization: Bearer`),
  pinned to `HS256`. The token is trusted only to name a membership id — the
  request handler re-reads `workspace_id`, `role`, `business_id` and `status`
  from the DB every call, so a role change or a removed member takes effect
  immediately and a tampered token is rejected. The server refuses to start in
  production without a `JWT_SECRET` of 32+ chars (that key *is* the tenant
  boundary); it warns in dev.
- **Permissions** — 24-permission catalog (`src/permissions.ts`), default grants
  per role, checked at the route. Owner bypasses every check. Client-portal
  accounts are scoped to their own business's orders/invoices and are shut out
  of workspace-wide reads (activity feed, dispatch, analytics, team).
- **Money** — stored as `REAL`, always rounded to cents. Line prices are
  VAT-inclusive; `subtotal` / `vat_total` are extracted per line using each
  product's rate (matches the prototype's `computeOrderTotals`).
- **Inventory** — single implicit warehouse; `on_hand` / `reserved` live on
  `products`, every change also appends an `inventory_movements` row.
- **Audit** — every mutation writes an `activity_log` row (feeds the activity
  drawer) and, for orders, an `order_events` row.
- **Errors** — `{ error: { code, message, details } }`; `400` bad request,
  `401` no/expired token, `403` missing permission, `404` not found / wrong
  tenant, `409` stock conflict, `422` wrong pipeline stage.

## Deploying for multiple tenants

1. **`JWT_SECRET`** — set a random 32+ char value (`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`). This key is the tenant boundary. `NODE_ENV=production` makes a missing/weak one a hard startup failure.
2. **`NODE_ENV=production`** — disables the `/_db` browser entirely and the dev-only warnings.
3. **`CORS_ORIGIN`** — set to your web app's origin(s), comma-separated.
4. **`DATABASE_PATH`** — point at a persistent volume. (SQLite is fine for a single node; move to Postgres before you run the API on more than one process — the schema and queries port directly.)
5. **TLS + a reverse proxy** in front; keep `HOST` on loopback if the proxy is local.

## Files

```
src/                TypeScript, run directly by Node 24 (type stripping — no build step)
  server.ts        start the API on PORT
  app.ts           buildApp(): Fastify instance, CORS, error envelope, routes
  db.ts            better-sqlite3 connection; applies schema.sql on open
  schema.sql       DDL
  types.ts         Auth + request-shape types
  rows.gen.ts      one interface per table, GENERATED from schema.sql (npm run gen:rows)
  auth.ts          Argon2id hashing (bcrypt fallback), JWT, requireAuth / requirePerm guards
  permissions.ts   permission catalog + role grants
  events.ts        activity_log / order_events writers
  util.ts          ids, money, workspace-scoped code sequences, ApiError, oneOf()
  migrate.ts       apply schema
  seed.ts          schema only (DB starts empty; --reset drops all tables)
  routes/          auth, products, businesses, orders, team, invoices, misc, db-viewer
  db-view.ts       tables / dump / query / watch
scripts/           gen-row-types.ts (schema.sql → rows.gen.ts)
test/              Vitest suites (api, tenancy, passwords, rows) + fixture.ts (test-only data)
data/magazin.db    the database (gitignored)
```
