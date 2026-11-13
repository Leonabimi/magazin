# Magazin — Distribution OS

Vite + React 19 frontend + Fastify/SQLite backend for a B2B beverage
distribution platform (Owner / Staff / Client portals). The frontend talks to
the backend over a small typed REST client (`src/api.ts`);
when the API is unreachable it falls back to in-memory seed data so the UI
still renders offline.

Multi-tenant: each "magazine" (supplier) is an isolated workspace. The database
ships **empty** — create a workspace by signing up an owner, load the Kosovo
demo (`cd backend && npm run demo:kosovo`), or build three demo workspaces with
the Playwright builder in `e2e/`.

## Documentation

| Read | For |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | working in the repo: map, commands, rules, definition of done (agents start here; [`AGENTS.md`](AGENTS.md) points to it) |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | how it is built: request flow, tenancy, data model, order pipeline, invariants, recipes |
| [`docs/APP-GUIDE.md`](docs/APP-GUIDE.md) | every screen, per role, with screenshots |
| [`docs/FEATURES.md`](docs/FEATURES.md) | every feature and every login role, in plain language |
| [`docs/TESTING.md`](docs/TESTING.md) | the four test layers, coverage gates, how to add a test |
| [`src/README.md`](src/README.md), [`backend/README.md`](backend/README.md) | file-by-file maps; endpoints and environment |
| [`docs/DEPLOY.md`](docs/DEPLOY.md), [`docs/MOBILE.md`](docs/MOBILE.md), [`docs/DESKTOP.md`](docs/DESKTOP.md) | production, phone apps, desktop apps |

## Test

```sh
npm test                    # app: logic + every screen (vitest, no server)
cd backend && npm test      # API: pipeline, tenancy, permissions (no server)
npm run lint && npm run typecheck && node scripts/i18n-check.mjs
```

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

## Deploy (one server)

`deploy/` runs Magazin behind Caddy, which handles HTTPS automatically:

```sh
cd deploy && cp .env.example .env   # DOMAIN, ACME_EMAIL, JWT_SECRET
docker compose up -d
docker compose exec app npm run create-owner -- owner@distributor.com "Name" "Company"
```

The step-by-step guide is in **`docs/DEPLOY.md`**. It covers the server, domain, updates, backups,
monitoring and security. Sign-up is closed in production. GitHub publishes the image
(`ghcr.io/<owner>/magazin`) on every push to `main`.

The API serves the built web app at `/` and itself at `/api`. Put it behind
HTTPS. The image is a client build (`VITE_DEMO=0`), so it has no demo
accounts and never falls back to sample data. Only the product tour uses the
built-in sample data, without signing in. See `docs/MOBILE.md`.

Phone notifications with the app closed need Firebase (Android) and/or APNs
(iPhone) keys on the server: `FCM_SERVICE_ACCOUNT`, `APNS_*`. See
`docs/MOBILE.md` → *Setting up push notifications*. Without them the apps
still update every 30 s while open.

## Phone app

- **Installable web app:** open the site on a phone → **Install the app** (or Add to Home Screen on iPhone).
- **Native Android / iOS (Capacitor):** `android/` and `ios/`. GitHub Actions builds an installable **APK** on every push to `main`.
  Locally: `npm run app:android` / `npm run app:ios`.

Full guide: [`docs/MOBILE.md`](docs/MOBILE.md).

## Desktop app

Windows (`.exe`), macOS (`.dmg`) and Linux (`.AppImage`, `.deb`), from `desktop/` (Electron). The
**Desktop app** workflow builds all three on every push to `main`.
Locally: `cd desktop && npm install && npm start`.

Full guide: [`docs/DESKTOP.md`](docs/DESKTOP.md).

## Sign in

After `npm run seed:data`, use any account from `e2e/report/SUMMARY.md`, e.g.
owner `owner@northwind.test` / `NW-pass-2026`. Or sign up a brand-new empty
workspace from the login screen ("Create workspace").

The order pipeline runs end-to-end against the real API:
`pending → approved → invoiced (picking) → picked (delivery) → delivered`,
with atomic stock reservation on placement and a real invoice created on the
finance step.

### Forgotten passwords

- **With email set up on the server** (`SMTP_URL`, see [`docs/DEPLOY.md`](docs/DEPLOY.md)): **Forgot password?** on the sign-in screen emails a 30-minute link to anyone, the owner included.
- **Staff / client logins:** the owner opens **Team** (or **Businesses → Portal logins**) → **Reset password**, and sends the temporary password privately.
- **The owner:** whoever runs the server issues one: `cd backend && npm run reset-password -- owner@company.com`
  (Docker: `docker exec <container> npm run reset-password -- owner@company.com`).

Every reset or password change signs out the devices that were signed in with the old password (a lost phone, a former employee's laptop).

## Guided demo

The sign-in screen has a **"Watch the 60-second demo"** button (no sign-in
needed) on every build, phones included: a 10-step tour that opens owner screens
and spotlights one part of each (`screens/demo-tour.tsx`). Production builds
(`VITE_DEMO=0`) run it on the built-in sample data and never touch the server,
and it ends with "Sign in". Demo builds sign in as the Kosovo demo owner
(`pronari@dardania-demo.com`) when the server is up, and end with "Start
exploring". Their sign-in screen also lists the Kosovo demo logins, one click
each (`DEMO_ACCOUNTS` in `session.ts`, password `Dardania-2026`); the server
needs `npm run demo:kosovo` for them to work.

The built-in sample (`src/prototype/data.tsx`) is the same Kosovo company, with two
months of orders dated back from today, so the tour shows the same thing with or
without the server. `DEMO_RESET=1 npm run demo:kosovo` deletes the demo workspace
on a server (and anything testers added to it) and builds it again.

## Reset / rebuild data

```sh
cd backend && npm run seed:reset      # wipe the DB back to empty schema
cd e2e && npm run seed:data           # rebuild the 3-magazine demo via the UI
```

## Project shape

```
src/
  api.ts               typed REST client (auth, reads, order lifecycle, CRUD) + domain types
  main.tsx             entry — imports CSS, mounts <App>
  styles/              CSS sheets, imported in order by main.tsx
  prototype/
    runtime.ts         shared runtime state: toast(), activity(), live data lists, app handle
    data.tsx           the offline Kosovo sample (the tour without a server; the smoke test)
    format.ts          money / date / initials formatting
    ui.tsx             Icon set, Avatar, Pill, Pipeline, StockBar
    improvements.tsx   Toast, CommandPalette, ActivityFeed (live), WeeklyRecap
    app.tsx            root App — live data wiring + reload(), Orders, dashboard
    screens/           login, client-portal, employee-shell, products, businesses,
                       invoices, audit, demo-tour (guided product tour), …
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

## Frontend toolchain

- **TypeScript** (`.ts`/`.tsx`), type-checked with TypeScript 7: `npm run typecheck`.
  The screens are mid-migration: `tsconfig.json` runs with `strict` off while
  component props get typed; `tsconfig.strict.json` lists the modules that
  already pass full strict mode.
- **React 19 + React Compiler** (automatic memoization) via `@vitejs/plugin-react`
  and the Babel compiler preset in `vite.config.js`. `npm run lint` enforces the
  Rules of React the compiler relies on.
- Plain ES modules: every file imports what it uses. State that changes at run
  time (toasts, activity feed, the live data lists) lives in `src/prototype/runtime.ts`.

## Live vs. offline

`app.tsx` sets `live = user.live`, which is `true` after a successful
`/auth/login`. In live mode every screen's mutation handler calls `api.*`
then `mzApp.current.reload()` (from `runtime.ts`) to refetch. If `/auth/login`
can't reach the API the login screen falls back to an offline demo backed by
`src/prototype/data.tsx`.
