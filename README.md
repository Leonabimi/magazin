# Magazin — Distribution OS

Vite + React 19 frontend + Fastify/SQLite backend for a B2B beverage
distribution platform (Owner / Staff / Client portals). The frontend talks to
the backend over a small REST client (`src/api.js`, exposed as `window.api`);
when the API is unreachable it falls back to in-memory seed data so the UI
still renders offline.

Multi-tenant: each "magazine" (supplier) is an isolated workspace. The database
ships **empty** — create a workspace by signing up an owner, or populate a full
demo with the Playwright builder in `e2e/`.

## Run the full stack

**1. Backend** (`backend/`) — Fastify + SQLite, no Docker, no DB server:

```sh
cd backend
npm install
npm run seed                   # create the schema (DB starts empty)
npm run dev                    # API on http://localhost:3001
```

See `backend/README.md` for the full endpoint list, data model and the
multi-tenant security notes.

**2. Frontend** (repo root):

```sh
npm install
npm run dev                    # http://localhost:5173  (reads VITE_API_URL from .env)
npm run build                  # production bundle to dist/
```

`.env` points the client at the API (`VITE_API_URL=http://localhost:3001`).

**3. Populate data** (`e2e/`) — optional; drives the real UI with Playwright:

```sh
cd e2e
npm install && npx playwright install chromium
npm run seed:data              # resets the DB, then builds 3 isolated magazines
```

This creates **3 magazines** (Northwind Drinks / Iberia Beverages / Costa
Wholesale), each with ~6 employees, ~8 client companies, ~12 products, client
logins and orders across every pipeline stage. Every account + password is
listed in `e2e/report/SUMMARY.md`. See `e2e/README.md`.

## Sign in

After `npm run seed:data`, use any account from `e2e/report/SUMMARY.md`, e.g.
owner `owner@northwind.test` / `NW-pass-2026`. Or sign up a brand-new empty
workspace from the login screen ("Create workspace").

The order pipeline runs end-to-end against the real API:
`pending → approved → invoiced (picking) → picked (delivery) → delivered`,
with atomic stock reservation on placement and a real invoice created on the
finance step.

## Guided demo

The login screen has a **"Watch the 60-second demo"** button (no sign-in
needed) — a 10-step guided tour of the offline seed data, independent of the
backend.

## Reset / rebuild data

```sh
cd backend && npm run seed:reset      # wipe the DB back to empty schema
cd e2e && npm run seed:data           # rebuild the 3-magazine demo via the UI
```

## Project shape

```
src/
  api.js               REST client → window.api  (auth, reads, order lifecycle, CRUD)
  main.jsx             entry — sets up globals, imports CSS + api.js, loads prototype modules
  setup-globals.js     installs window.React / window.ReactDOM / window.claude shim
  styles/              13 CSS sheets imported in the original handoff order
  prototype/
    data.jsx           offline seed data (used only when the API is unreachable)
    ui.jsx             Icon set, Avatar, Pill, Pipeline, StockBar
    improvements.jsx   Toast, CommandPalette, ActivityFeed (live), WeeklyRecap
    app.jsx            root App — live data wiring + reload(), ProductsScreen, Orders, dashboard
    screens/           login, client-portal, employee-shell, businesses, invoices,
                       demo-tour (guided product tour), …
backend/
  src/server.ts        start the API (TypeScript, run directly by Node 24)
  src/app.ts           buildApp(): Fastify, CORS, uniform error envelope, routes
  src/routes/          auth, products, businesses, orders, team, invoices, misc, db-viewer
  src/schema.sql       SQLite DDL       src/db.ts  connection (applies schema on open)
  src/auth.ts          Argon2id + JWT + requireAuth / requireStaff / requirePerm guards
  src/permissions.ts   24-permission catalog + per-role grants
  src/seed.ts          schema only (DB starts empty; --reset drops all tables)
  test/                Vitest: API, tenant-isolation, password suites (npm test)
e2e/
  seed-data.spec.js    Playwright: build 3 magazines through the real UI + report
  fixtures/dataset.js  the 3 magazines' data
  report/SUMMARY.md    every account / company / product / order + passwords (generated)
```

## How the frontend bootstrap works

The handoff bundle is written for `<script type="text/babel">` + UMD React —
each file exposes its symbols via `Object.assign(window, { … })` and references
others as bare identifiers. `src/main.jsx` keeps that model intact: it loads
`setup-globals.js` (installs `window.React` / `window.ReactDOM`), then `api.js`
(installs `window.api`), then each prototype module in the original
`index.html` order so every `Object.assign(window, …)` runs before a later
module references it.

## Live vs. offline

`app.jsx` sets `live = user.live`, which is `true` after a successful
`/auth/login`. In live mode every screen's mutation handler calls `window.api.*`
then `window.__mzApp.reload()` to refetch. If `/auth/login` can't reach the API
the login screen falls back to an offline demo backed by `src/prototype/data.jsx`.
