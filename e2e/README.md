# Magazin — browser checks and the demo data builder (Playwright)

Everything here drives a **running** app in a real browser. Unit and screen
tests that need no server live next to the code (`npm test`); see
[`../docs/TESTING.md`](../docs/TESTING.md).

| Script | Does |
|---|---|
| `golden-path.mjs` | one order through every role in the real UI, the driver on a phone: shop orders → approve → invoice → pick → deliver with cash → hand over → Finance counts → shop sees it paid. It places a real order: run it on a test server with the Kosovo demo data |
| `seed-data.spec.js` (`npm run seed:data`) | builds 3 demo workspaces through the UI (below) |
| `tour-screenshots.spec.js` | screenshots every screen for [`../docs/APP-GUIDE.md`](../docs/APP-GUIDE.md) |
| `shot.mjs` | one screenshot of one screen as one demo role and size, with JS errors and failed API calls (`node shot.mjs driver "My cash" phone`) |
| `responsive-audit.mjs` | every screen × 6 roles × 5 sizes: sideways scroll, JS errors, failed API calls, small touch targets (`BROWSER=webkit` for Safari's engine) |
| `desktop-smoke.mjs` | the Electron desktop app end to end |
| `android-smoke.mjs` | the Android app on an emulator (CI) |

## Demo data builder

Drives the **real UI** (Chromium) against the running frontend + API to create
demo data the way a person would: owner sign-up, invite employees, add client
companies, add products — then places orders as the client and moves them
through the pipeline as staff, and finally checks tenant isolation.

The server ships with an empty database. This is one way to populate it; the
quicker one is `cd backend && npm run demo:kosovo`. (The app's own offline demo,
`src/prototype/data.tsx`, is only used when no server can be reached.)

## Prerequisites

Both servers running. The run signs up new owners, so sign-up must be open:
it is on the dev server; a production build needs `SIGNUP=open`. Against one
server that also serves the app, give `API_URL` with `/api`
(`API_URL=http://host:port/api`): without it the app's service worker caches
the test's reads as if they were static files.

```sh
# terminal 1
cd backend && npm run dev          # API  http://localhost:3001

# terminal 2  (repo root)
npm run dev                        # web  http://localhost:5173
```

## Run

```sh
cd e2e
npm install
npx playwright install chromium    # first time only
npm run seed:data
```

`globalSetup` resets the database to empty, then the run creates everything
through the browser. Pass `KEEP_DB=1` to skip the reset and add to whatever is
already there.

## What it creates

Three independent "magazines" (supplier workspaces), fully isolated from each
other:

| Tag | Magazine | City | Owner login |
| --- | --- | --- | --- |
| `NW` | Northwind Drinks | Barcelona | `owner@northwind.test` / `NW-pass-2026` |
| `IB` | Iberia Beverages | Madrid | `owner@iberia.test` / `IB-pass-2026` |
| `CW` | Costa Wholesale | Valencia | `owner@costa.test` / `CW-pass-2026` |

Per magazine: 6 employees (2 manager / 1–2 finance / 1–2 warehouse / 1–2 driver),
7–9 client companies (`[NW] …` / `[IB] …` / `[CW] …`), 11–12 products
(`NW-P01 …`), one client-portal login per ordering company (`<tag>client-2026`),
and 6 orders spread across every pipeline stage (`pending → … → delivered`).

## Output

- **`report/SUMMARY.md`** — every account, company, product, order and password,
  grouped by magazine, plus the tenant-isolation results and the issues found
  during the build.
- **`report/magazines.json`** — the same, machine-readable.
- **`report/screenshots/`** — the Businesses / Products / Orders / Dispatch /
  Invoices / Analytics screens rendered from the live data.
- **`npm run report`** — opens the full Playwright HTML report (traces on
  failure).

## Files

```
playwright.config.js   1 chromium project, 1440×900, serial
global-setup.js         checks both servers, resets the DB
fixtures/dataset.js      the 3 magazines' data (names, roles, prices…)
lib/ui.js               page-object helpers (signup, invite, addBusiness, addProduct)
seed-data.spec.js        the run: build ×3 → pipeline → screenshots → isolation → report
golden-path.mjs          one order through every role, the driver on a phone
tour-screenshots.spec.js docs/screenshots for the app guide
responsive-audit.mjs     the responsive audit (writes report/responsive/, not committed)
desktop-smoke.mjs        Electron smoke test      android-smoke.mjs   Android emulator smoke test
```
