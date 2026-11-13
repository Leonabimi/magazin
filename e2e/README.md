# Magazin — browser checks and the demo data builder (Playwright)

Everything here drives a **running** app in a real browser. Unit and screen
tests that need no server live next to the code (`npm test`); see
[`../docs/TESTING.md`](../docs/TESTING.md).

| Script | Does |
|---|---|
| `flow/` (`npm run flow`) | **the whole app from an empty database**: sign-up to the VAT books, every role, numbers checked ([below](#full-flow-run-flow)) |
| `golden-path.mjs` | one order through every role in the real UI, the driver on a phone: shop orders → approve → invoice → pick → deliver with cash → hand over → Finance counts → shop sees it paid. It places a real order: run it on a test server with the Kosovo demo data |
| `seed-data.spec.js` (`npm run seed:data`) | builds 3 demo workspaces through the UI (below) |
| `tour-screenshots.spec.js` | screenshots every screen for [`../docs/APP-GUIDE.md`](../docs/APP-GUIDE.md) |
| `shot.mjs` | one screenshot of one screen as one demo role and size, with JS errors and failed API calls (`node shot.mjs driver "My cash" phone`) |
| `responsive-audit.mjs` | every screen × 6 roles × 5 sizes: sideways scroll, JS errors, failed API calls, small touch targets (`BROWSER=webkit` for Safari's engine) |
| `desktop-smoke.mjs` | the Electron desktop app end to end |
| `android-smoke.mjs` | the Android app on an emulator (CI) |

## Full-flow run (`flow/`)

One run of the whole product, the way people use it, from an empty database.
It starts its own servers on spare ports (a mail sink, the API on a fresh
`backend/data/e2e-flow.db`, the web app), so a dev server on 3001 / 5173 can
keep running:

```sh
cd e2e
npm install && npx playwright install chromium   # first time only
npm run flow                                     # 122 tests, about 15 minutes
npm run flow:webkit                              # the same in Safari's engine (about 20 minutes)
npm run flow:coverage                            # the same, measuring which lines of the app and the API ran
npm run flow:report                              # the HTML report, traces of any failure
```

`flow:coverage` records Chromium's V8 coverage of the app (mapped back to
`src/` through Vite's source maps, `flow/coverage.js`) and Node's coverage of
the API (`NODE_V8_COVERAGE`). `flow/coverage-report.mjs` then prints line
coverage for the full flow, for the unit tests and for both together, and the
files with the most lines that neither ran (`LINES=1` adds the line numbers).
It counts lines and branches (each path of each `if`, `?:`, `&&` / `||` and
default argument). The app is measured without the React Compiler (its memo
checks would count as branches): for the unit tests' part, first run `npm run
test:coverage:source` in the repo and `npm run test:coverage --
--coverage.reporter=json` in `backend/`. Reports land in `report/flow/coverage/`.

Push notifications are on in its API, to throwaway Firebase and Apple keys:
`flow/push-sink.mjs` is loaded into the API (`node --import`), answers both
services and records each message in the mail sink. The camera spec gives
Chromium a fake camera filming a real EAN-13 (`flow/barcode-video.js`).

The specs run in order and hand each other what they made through
`report/flow/state.json`. Each checks the screens **and** what the server
stored (API reads and read-only SQL), and fails on any JavaScript error or
unexpected failed API call on the page.

| Spec | Covers |
|---|---|
| `00-signup` | the three doors, Shqip/English, sign-up checks, the new workspace, sign-out/in, wrong passwords, the lockout |
| `01-settings` | company details (NUI, VAT no., IBAN checksum), the server's checks, delivery days / cut-off / minimum → next delivery dates, test fiscal receipts, the register |
| `02-team` | one invite per role by email, each person opens the link and sees exactly their role's screens; resend, reset, remove; who may manage whom |
| `03-products` | the product form (VAT 18/8/0, decimal commas, crates and kegs), CSV import (checked, all-or-nothing, updates), receiving by code, edit, categories, accent-free search, export, purchase prices by role |
| `04-businesses` | four shops (one an individual), portal logins (typed and invited), drivers' zones, prices per shop, a shop added by the manager with credit set by Finance, who sees what |
| `05-promotions` | product / category-for-Gold / whole-catalog / future / paused deals, what each shop is shown, the server's checks |
| `06-shop-orders` | shops order in their portal: own prices vs promotions to the cent, the cart's nudge and savings, delivery days, the minimum, stock caps, changing a pending order, a retried checkout, standing orders placed by the server, shops never seeing each other |
| `07-staff-orders` | a pasted WhatsApp message (an unknown line), delivery today, a phone order under the minimum |
| `08-pipeline` | cancel, approve (one and bulk), change after approval, invoices without gaps, a void with a credit note, scan-to-pick, drivers by zone / least busy, Dispatch, deliveries with cash, returns, empties, one offline, a consumer receipt |
| `09-finance` | transfers in parts, undo a payment, the account statement, shop credit paid back, drivers' cash handed over and counted, VAT books with a purchase invoice, a receipt cancelled |
| `10-returns-empties` | the warehouse checks returns (write off, back to stock, missing), the returns report, empties per shop and a count, inventory |
| `11-vans` | load a van, sell from it (paid, pay later, offline), count it back with one missing |
| `12-reports` | revenue and margin without VAT recomputed from the lines vs API and screens, audit log, roles, Ctrl+K, printing invoices, every screen of every role |
| `13-isolation` | a second company: empty, 404 on everything of the first, `EMAIL_IN_USE`, forged and stale tokens |
| `14-albanian` | every screen of every role in Albanian: no translated English left on screen; money and dates the Albanian way |
| `15-accounts` | forgot password by email, change password, delete a staff login, a shop login (anonymised), a whole company |
| `16-platform` | the operator (`create-owner`): every company, a monthly plan, its invoice, mark paid, read-only after 14 days late, app errors marked fixed |
| `17-phones` | on a phone: the shop orders with the tab bar and the top-bar cart, the manager's open app picks it up by itself (live refresh), the driver delivers from an order card, the Owner's menu drawer |
| `18-devices` | push notifications to Android and iPhone (Firebase and Apple answered by `flow/push-sink.mjs`): who is told at each step, in their phone's language, dead tokens forgotten, a deal announced once; the camera scanner reading a real EAN-13 from Chromium's fake camera (receiving stock, the shop's Scan); invoice, credit note and receipt printed to PDF |
| `19-corners` | what coverage showed was left: a session ended elsewhere, the weekly recap, activity feed and assistant, appearance tweaks, moving several orders at once, a checkout the server refuses, the offline banner and a delivery refused after an offline confirm, the catalog's filters, the app with no server (demo data), the 60-second tour, a backup copy, a standing order skipped for want of stock |
| `20-integrity` | `npm run db:check` and the invariants read back: stock = movements = open orders, balances = open invoices, numbering, timelines, tenancy, the register |

While writing a spec, `REUSE=1 npm run flow -- flow/08-pipeline.spec.js`
re-runs one file against servers that are already up and the state the
earlier specs left (start them the way `flow.config.js` does).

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
flow.config.js         the full-flow run: its own servers, fresh database, serial
flow/                   00-signup … 20-integrity specs, lib.js (helpers), data.js (the catalog and shops), mail-sink.mjs (email and push recorder), push-sink.mjs (Firebase/Apple stand-ins, loaded into the API), barcode-video.js (fake camera), coverage.js + coverage-report.mjs (flow:coverage), ports.js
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
