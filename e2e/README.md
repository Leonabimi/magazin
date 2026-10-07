# Magazin — end-to-end data builder (Playwright)

Drives the **real UI** (Chromium) against the running frontend + API to create
demo data the way a person would: owner sign-up, invite employees, add client
companies, add products — then places orders as the client and moves them
through the pipeline as staff, and finally checks tenant isolation.

There is **no mock/seed data** in the app anymore. This is how you populate a
fresh database.

## Prerequisites

Both servers running:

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
```
