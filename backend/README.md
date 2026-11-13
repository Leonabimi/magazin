# Magazin API (`backend/`)

The server for Magazin: Fastify 5 + SQLite (better-sqlite3) on Node 24.
Node runs the TypeScript files directly, so there is no build step. One
process serves the API (at `/` and `/api`) and, in production, the built web
app. How it fits together: [`../ARCHITECTURE.md` §2](../ARCHITECTURE.md#2-backend-backendsrc).
Rules for changing it: [`../CLAUDE.md`](../CLAUDE.md#rules).

## Run

```sh
cd backend
npm install
npm run dev            # API on http://localhost:3001 (restarts on change); creates an empty database
npm run demo:kosovo    # optional: the Kosovo demo workspace — every login uses Dardania-2026
```

Then run `npm run dev` in the repo root for the app at http://localhost:5173.
The app's dev server proxies `/api` here.

| Script | Does |
| --- | --- |
| `npm run dev` / `npm start` | start with / without restart-on-change |
| `npm run demo:kosovo` | add the Kosovo demo (5 staff, 10 shops, ~60 orders, a standing order, one shop that stopped ordering, one with shop credit, a loaded van); safe to re-run; on a closed-sign-up server prefix `SIGNUP=open`; `DEMO_RESET=1` deletes the demo workspace (and what testers added) and builds it again |
| `npm run create-owner -- email "Name" "Company"` | new distributor on a production server (sign-up closed); prints a temporary password |
| `npm run reset-password -- email` | new temporary password for a locked-out login |
| `npm run migrate` / `npm run seed` | create the schema (also happens on start); `seed:reset` / `db:reset` drop everything |
| `npm run backup` | one consistent database copy into `BACKUP_DIR` |
| `npm test` / `npm run test:coverage` | the API tests (no server needed) / with coverage gates |
| `npm run typecheck` | `tsc`, strict, no emit |
| `npm run db:tables` · `db:dump <table> [n]` · `db:query "SELECT …"` · `db:watch [table] [sec]` | inspect the database from the terminal |
| `npm run db:check [workspaceId]` | check that the stored numbers agree (stock, orders, invoices, balances, shop credit, tenancy, fiscal register); exit 1 on any problem; read-only |

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | `3001`, `0.0.0.0` | where it listens |
| `DATABASE_PATH` | `data/magazin.db` | the SQLite file |
| `JWT_SECRET` | dev key, with a warning | signs sessions; **production refuses to start without 32+ chars** |
| `JWT_TTL` | `30d` | session length |
| `SIGNUP` | `open` in dev, `closed` in production | whether the sign-in screen can create workspaces |
| `CORS_ORIGIN` | dev origins | allowed web origins, comma-separated (the desktop app's `app://magazin` is always allowed) |
| `TRUST_PROXY` | off | how many proxies sit in front (`1` behind Caddy): only the address the nearest one added is believed, so a client can't forge its IP past the sign-in lockout |
| `BACKUP_DIR`, `BACKUP_KEEP` | off, 14 | daily backups and how many to keep; also where a database is copied before an upgrade changes it (`pre-upgrade-<time>.db`) |
| `SERVE_WEB`, `WEB_DIST` | on if `../dist` exists | serve the built app at `/` (from `WEB_DIST`) |
| `NODE_ENV` | — | `production`: closed sign-up, strict `JWT_SECRET`, no `/_db` |
| `LOG_LEVEL` | `info` | Fastify log level (`silent` in tests) |
| `DB_VIEWER` | local-only | `/_db` browser; `off` in the Docker image |
| `FCM_SERVICE_ACCOUNT`, `APNS_*` | off | push notifications ([`../docs/MOBILE.md`](../docs/MOBILE.md)) |
| `AUTH_MAX_FAILURES` | 8 | failed sign-ins per IP+email per 15 min before a lock |
| `AUTH_MAX_IP_FAILURES` | 30 | failed sign-ins from one IP per 15 min, whatever the emails, before that IP's sign-ins lock. Behind a proxy it needs `TRUST_PROXY` set, or every visitor shares the proxy's address |
| `SMTP_URL`, `MAIL_FROM`, `PUBLIC_URL` | off | email: "Forgot password?" links and invites (`mail.ts`). `SMTP_URL` like `smtps://user:password@smtp-relay.brevo.com:465`; `PUBLIC_URL` is where the links open. All three, or none |
| `MAIL_TRANSPORT` | — | `memory`: keep emails in `outbox` instead of sending (tests) |
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL`, `OPERATOR_NUI` | placeholders | the company that runs the service, in the Privacy Policy and Terms (`legal.ts`) |
| `OPERATOR_IBAN`, `OPERATOR_BANK`, `OPERATOR_VAT_RATE` | empty, 0 | printed on the monthly invoice to each company (`billing.ts`); the VAT rate splits the price on it |
| `OPERATOR_EMAILS` | none | Owner logins (comma-separated) that run this server: they get Platform (`routes/ops.ts`); anyone else gets 404 there. Sign-up and invites refuse these emails, so create that login with `npm run create-owner` |
| `ALERT_EMAIL` | off | where server and app errors are emailed, at most once an hour per error (`errors.ts`; needs email) |
| `ALERT_MAX_PER_HOUR` | 10 | alert emails an hour in all, whatever the errors |
| `VAN_SALES` | off | `on`: van sales (Vans, My van, `/van/*`; `features.ts`). Off, its endpoints answer 404 and the app hides it. Read at start-up |

## Files

```
src/
  server.ts        start: listen, daily backups, standing-order runner (every 5 min)
  app.ts           buildApp(): /api prefix, security headers + CSP, CORS, compression, error envelope, static web app, routes
  db.ts            SQLite connection, tx(), migrate(): a copy of the database first when it will change, then schema.sql + ADDED_COLUMNS
  schema.sql       every table (see ARCHITECTURE.md §2.3)
  auth.ts          Argon2id passwords (bcrypt upgraded), JWT, authenticate / requireAuth / requirePerm / requireStaff, existingLogin (EMAIL_IN_USE)
  permissions.ts   the 25 permissions and the grants per role (source of truth)
  events.ts        logActivity() (activity feed) and orderEvent() (order timeline → push)
  util.ts          ids, money(), order/business codes, ApiError helpers, oneOf()
  countries.ts     per-country VAT rates, tax-id label, time zone (Kosovo, Spain)
  delivery.ts      delivery days, cut-off and the next delivery dates (pure)
  dispatch.ts      which driver a picked order goes to: the zone's driver, else the least busy
  promotions.ts    volume discount rules (pure; the app has an identical copy)
  shop-prices.ts   prices agreed with one shop; the cheaper of those and a promotion (pure; the app has an identical copy)
  cash.ts          drivers' door cash per day: Hand over, Finance's count, the difference
  statement.ts     a shop's account statement (kartela): opening, lines with running balance, closing, unpaid by age
  payments.ts      applyPayment(): invoice amount_paid + shop balance; undoPayment() / undoBlock(): a payment booked by mistake, undone (who may, when)
  shop-credit.ts   money owed to a shop (shop_credits): from returns, cancelled paid invoices, cash above what was due; used on an invoice, paid back, or corrected when door cash was entered by mistake
  empties.ts       returnable crates and kegs: the movements ledger and each shop's balance
  returns.ts       goods given back at delivery: the credit note, the warehouse check, restocking
  features.ts      switched parts of the app (VAN_SALES), off unless set; GET /health tells the app
  van.ts           van sales: load a driver's van, sell from it (order + invoice + cash at once, offline sales sync later), the evening count; missing goods
  fiscal-docs.ts   tax invoices and credit notes: sequential numbers, frozen parties, the sealed register
  fiscal-receipts.ts  receipts for final consumers: content per ATK's spec, test signing, queue, cancellation
  sales-book.ts    the monthly sales book: invoices and credit notes, buyer NUI, taxable amount and VAT per rate; periodOf()
  purchase-book.ts supplier invoices for the purchase book: checks (rate, VAT, duplicates), totals per rate
  push.ts          FCM / APNs: who to notify for each order event, in their language
  ratelimit.ts     sign-in failure counting and lockout (per IP+email, and per IP)
  mail.ts          email out through SMTP (off until set); buttonMail(): one-button emails in Albanian + English
  auth-links.ts    one-time links in emails: "Forgot password?" (30 min) and invites (7 days); only token hashes stored
  legal.ts         the Privacy Policy and Terms (Albanian + English), LEGAL_VERSION, legalPage(): the HTML served at /privacy and /terms
  billing.ts       Magazin's own subscription: billingState() (free/trial/active/due_soon/overdue/locked), monthly invoices (runBilling, hourly), markPaid, isLocked
  errors.ts        server and app crashes: one row per distinct error (fingerprint) with a count, hourly alert email (10 an hour in all), 90-day prune, process watch
  integrity.ts     checkIntegrity(): the stored numbers read back against the invariants (ARCHITECTURE.md §4)
  backup.ts        online SQLite backups; one that fails is reported like a crash
  workspace-data.ts  a workspace as a whole: the full export, and deletion 30 days after the Owner asks (hourly job)
  types.ts         Auth, row and request types
  create-owner.ts · reset-password.ts · demo-kosovo.ts · seed.ts · migrate.ts · db-view.ts · db-check.ts   hand-run scripts
  routes/
    auth.ts        sign-up, login, logout, /me, password change, delete account, forgot password + email links
    orders.ts      the pipeline; insertOrder() shared with standing orders; PATCH (change order)
    standing.ts    standing orders + runStandingOrders()
    promotions.ts  volume discounts; activePromos() used to price orders
    shop-prices.ts prices per shop; shopPricesOf() used to price orders; the month's report
    cash.ts        drivers' cash (mine, hand over, count) and GET /businesses/:id/statement
    shop-credit.ts a shop's credit (GET /businesses/:id/credit) and paying it back
    fiscal.ts      fiscal receipts: list, read, cancel
    empties.ts     empties balances, history, counted corrections
    returns.ts     returns at delivery: the list and the warehouse check
    van.ts         van sales: the driver's van, a sale, back at the warehouse; loading and counting vans
    purchases.ts   the purchase book and the month's VAT to pay
    products.ts    catalog, stock receive, CSV import
    businesses.ts  shops, their portal logins
    legal.ts       /privacy and /terms, and the Owner's POST /legal/accept
    billing.ts     the operator's Clients (GET/PATCH /ops/clients, /ops/invoices…) and the Owner's GET /billing
    ops.ts         for the operator (OPERATOR_EMAILS): the error list; POST /errors where apps report their crashes
    team.ts        staff members, password reset
    invoices.ts    invoices, payments, voids, receivables aging
    workspace.ts   company details, delivery schedule
    misc.ts        activity feed, dispatch board, roles, analytics, /pulse, push devices
    db-viewer.ts   /_db read-only browser (dev)
test/              vitest suites + fixture.ts (the Spanish test workspace) — see docs/TESTING.md
data/              the database files (gitignored)
```

## Endpoints

All are JSON. Every one except `/health` and `/auth/*` needs `Authorization: Bearer <token>`.
Errors are `{ "error": { "code", "message", "details" } }`:

| Status | Meaning |
|---|---|
| 400 | bad input |
| 401 | no, expired or revoked session |
| 403 | missing permission |
| 404 | not found, or another tenant's id |
| 409 | `STOCK_SHORTAGE` |
| 422 | `WRONG_STAGE` (`details: { stage, expected }`: where the order is now), `DELIVERY_DATE`, `BELOW_MINIMUM`, `NOT_ENOUGH_CREDIT` |

| Endpoint | Guard | Notes |
|---|---|---|
| `GET /health` | — | `{ ok, signup }` |
| `POST /auth/signup` · `/auth/login` · `/auth/logout` | — | login takes `portal` (owner/staff/client); an unknown email gets the same 401 after the same hashing work; logout ends the session it is sent with (that token is refused from then on) |
| `POST /auth/logout-everywhere` | signed in | every session of this login ends, this one too; its phones stop getting push |
| `GET /me` | signed in | user, membership, permissions, workspace country, address and `timeZone` (the app's "today") |
| `POST /auth/password` · `/auth/delete-account` | signed in | password change signs out other devices. delete-account: staff and shops close their login at once; the Owner (typing the workspace name) schedules the workspace's deletion 30 days ahead: `{ deleted: 'scheduled', on }`, and `/me` carries `deletion: { requestedAt, on }` |
| `POST /auth/delete-account/cancel` | the Owner | keeps the workspace; works while it is read-only |
| `GET /pulse` | signed in | version stamp for live refresh |
| `POST /push/devices` · `/push/devices/forget` | signed in | phone push tokens |
| `GET /workspace` | signed in | company details, delivery schedule, next delivery dates |
| `GET /workspace/export` | `adm.billing` | everything in the workspace as one JSON file (`workspace-data.ts`): every table, no password hashes, tokens or keys |
| `PATCH /workspace` | `adm.billing` | IBAN checked; `deliveryDays`, `orderCutoff`, `minOrder`; `vatNumber`, `exemptNote`; `fiscalMode` (off/test; atk refused), `fiscalUnit`, `fiscalPos` |
| `GET /products` · `GET /products/:id` | `inv.view` | `cost_price` only for `fin.view` (a shop gets no `supplier` either) |
| `POST /products` · `PATCH/DELETE /products/:id` · `POST /products/import` | `inv.edit` | import is checked first, all-or-nothing (`dryRun`); a cost (`costPrice`) needs `fin.view`, else 403, even unchanged |
| `POST /products/:id/receive` | `inv.receive` | adds stock |
| `GET /businesses` · `GET /businesses/:id` | `ord.view` | `credit`: the shop credit it has now (money we owe it); `balance`, `payment_terms_days`, `credit` and `notes` only for `fin.view` (a shop's own login: all but `notes`) |
| `POST /businesses` · `DELETE /businesses/:id` · `GET/POST /businesses/:id/contacts` | `adm.users` or `ord.approve` | contacts = the shop's portal logins; a new shop gets 30 days unless the caller has `fin.credit` (else 403); no tiers or credit limits (sent ones are ignored); a contact email that has a login outside this workspace → 409 `EMAIL_IN_USE` |
| `PATCH /businesses/:id` | `adm.users`, `ord.approve` or `fin.credit` | checked per field: `paymentTermsDays` needs `fin.credit`, the rest `adm.users` or `ord.approve`; unchanged values pass; a refused change → 403 and nothing is saved |
| `GET /orders` | `ord.view` | `?since=<cursor>` delta; shops see their own |
| `GET /orders/:id` | `ord.view` | with its events |
| `POST /orders` | `ord.create` | `Idempotency-Key`; `deliveryDate`, `channel`; shops get the minimum |
| `PATCH /orders/:id` | `ord.create` | change lines / day / note before invoicing (shops: while pending) |
| `POST /orders/:id/approve` · `/cancel` | `ord.approve` | cancel only before delivery; a paid invoice is cancelled too and what was paid becomes shop credit (`credited`) |
| `POST /orders/:id/invoice` | `fin.invoice` | creates the invoice |
| `POST /orders/:id/pick` | `inv.adjust` | stock leaves; the driver is chosen (`dispatch.ts`) |
| `POST /orders/:id/assign-driver` | `log.assign` (Owner only) | `{ driverUserId }`: sets or changes the driver of an order at "delivery"; `/pick` already chose one (`dispatch.ts`) |
| `POST /orders/:id/deliver` | `log.view` | proof, `cashCollected` (above what is due: a cash payment without an invoice and shop credit), `deliveredAt` (offline), `returns: [{ sku, qty, reason }]` (credited before the cash; above what was due when prepaid: shop credit). Sent again by the person it is booked to with the same `deliveredAt` (a lost answer, the outbox): 200 with the order, nothing changes; otherwise `WRONG_STAGE` |
| `GET /standing-orders` | `ord.view` | shops see their own; staff `?businessId=` |
| `POST /standing-orders` · `PATCH/DELETE /standing-orders/:id` | `ord.create` | days must be delivery days; lines must be this workspace's products (POST 400, PATCH 404) |
| `GET /promotions` | signed in | staff: all; a shop: only those that apply to it today |
| `POST /promotions` · `PATCH/DELETE /promotions/:id` | `ord.discount` | product / category / all, `minQty`, `discountPct` (≤ 90), dates; every deal is for every shop (`tiers` is ignored) |
| `GET /shop-prices` | `ord.discount`, `ord.create` with `?businessId=`, or the shop's own | drivers / warehouse / finance get 403; a shop sees only its own |
| `POST /shop-prices` · `DELETE /shop-prices/:id` | `ord.discount` | `{ businessId, productId \| null, kind: 'price' \| 'pct', value, endsOn? }`; one per shop and product (replaces); a fixed price needs a product and must be below its catalog price |
| `GET /shop-prices/report?month=` | `ord.discount` | per shop: its prices, orders and the discount they gave |
| `GET /cash/mine?day=` · `POST /cash/mine/handover` | `log.view` | the signed-in driver's door cash that day; Hand over records it (`NOTHING_TO_HAND_OVER`, `ALREADY_CONFIRMED`) |
| `GET /cash/drivers?day=` \| `?month=` | `fin.view` | every driver-day: total, declared, expected, counted, difference, late |
| `POST /cash/drivers/confirm` | `fin.payment` | `{ driverId, day, counted, note? }`; a shortfall is only recorded (`ALREADY_CONFIRMED`, `NOTHING_TO_COUNT`) |
| `GET /businesses/:id/statement?from=&to=` | `fin.view` or the shop's own | the kartela; default this year to today; shop credit used is a `credit_applied` line that moves no balance, credit paid back a `refund` debit, door cash corrected a `correction` debit |
| `GET /businesses/:id/credit` | `fin.view` or the shop's own | `{ available, movements }` (a shop's login gets no notes or names) |
| `POST /businesses/:id/credit/refund` | `fin.payment` | `{ amount, method: 'cash' \| 'transfer', reference?, note? }`; more than it has → `NOT_ENOUGH_CREDIT` |
| `POST /businesses/:id/credit/correct` | `fin.payment` | `{ creditId, amount, note }`: door cash entered by mistake, taken back from an `overpaid` row; the driver's day drops with it; `NOT_DOOR_CASH`, `CORRECTION_TOO_LARGE` (`details.left`), `NOT_ENOUGH_CREDIT`; a reason is required |
| `GET /fiscal/sales-book?month=YYYY-MM` (or `from`/`to`) | `fin.vat` | the sales book: one row per invoice and credit note (negative), VAT per rate, totals |
| `GET /purchases?month=` · `POST /purchases` · `DELETE /purchases/:id` | `fin.vat` | supplier invoices: `supplier`, `number`, `date`, `rates: { "18": { net, vat? } }` (VAT worked out when left out; must match within rounding) |
| `GET /fiscal/vat?month=` | `fin.vat` | VAT on sales, on purchases, and to pay |
| `GET /empties` · `GET /empties/history` | `ord.view` | crates/kegs each shop holds; a shop sees only its own; staff `?businessId=` (`&productId=` for history) |
| `POST /empties/adjust` | `inv.receive` | `{ businessId, productId, count }` (the counted balance) or `qty` (a change), optional `note` |
| `GET /returns` | `ord.view` | `?open=1` (not yet checked) or `?month=` / `from`/`to`; a shop sees only its own |
| `POST /returns/:id/receive` | `inv.receive` | `{ qty }` counted on the truck; refused/wrong goods go back into stock; `ALREADY_CHECKED` |
| `GET /van/mine` | `log.van` | the driver's van not counted yet (`load`: lines with `loaded`, `sold`, `in_van`, `list_price`, `vat_rate`) and `pricing` (`promotions`, every shop's `shopPrices` for what is in it); `{ load: null }` when empty |
| `POST /van/mine/back` | `log.van` | the driver is back: the load waits for the count (`status: 'back'`) |
| `POST /van/sales` | `log.van` | `{ loadId, businessId, lines, cash?, emptiesReturned?, signedByName?, notes?, at? }` from the driver's own load: a delivered order (`van_load_id`) with its invoice, cash and empties at once → `{ order, invoice }` (the printable invoice). `Idempotency-Key` replays a resend. `at` (within 7 days): a sale made offline, with that day as the date of supply and the cash day. `VAN_SHORTAGE` (`details.shortages`), `VAN_CLOSED` (counted, and the sale isn't from before the count) |
| `GET /van/sales/:id/invoice` | `log.van` | the printable invoice of one of the driver's own van sales (the Owner: any) |
| `GET /van/loads` | `inv.adjust` or `inv.receive` | loads not counted yet and those counted in the last 14 days, without prices |
| `POST /van/loads` | `inv.adjust` | `{ driverUserId, lines }`: the goods leave warehouse stock; again before the count adds to the open load; `STOCK_SHORTAGE`, `VAN_NOT_COUNTED` (the van is back and waits for its count) |
| `POST /van/loads/:id/check` | `inv.receive` | `{ counts: { productId: n } }` (left out = all there): back into stock; what is short is missing; `ALREADY_CHECKED` |
| `GET /invoices` · `GET /invoices/:id` | `fin.view` or the shop's own | |
| `POST /invoices/:id/payments` | `fin.payment` | `method: 'credit'` pays from the shop's credit (`NOT_ENOUGH_CREDIT`); invoices carry `credit_used`; the order gets a `paid` event, so the delta sync brings back its new `amount_due` |
| `POST /payments/:id/undo` | `fin.payment` | `{ reason }` (required): the payment is marked undone, never deleted; the invoice owes it again, a `credit` payment's credit comes back, the order gets a `payment_undone` event; Finance on the day it was recorded, then only the Owner (`UNDO_TOO_LATE`); door cash until the driver's day is counted (`CASH_COUNTED`); `RECEIPT_PRINTED`, `INVOICE_VOID`, `NOT_ON_INVOICE`, `409 ALREADY_UNDONE`. `GET /invoices/:id` payments carry `undone_on` (staff: `undo_reason`, `undone_by`; with `fin.payment`: `undo_blocked`, null when it may be undone) |
| `POST /invoices/:id/void` | `fin.invoice` | cancels by credit note; `reason` goes on it; what was paid becomes shop credit (`credited`); `INVOICE_HAS_RETURNS` once returns were credited; an order still in the warehouse is cancelled with it (`orderCancelled`), one out for delivery refuses (`ORDER_OUT_FOR_DELIVERY`); the order gets an `invoice_cancelled` event (delta sync) |
| `GET /credit-notes` · `GET /credit-notes/:id` | `fin.view` or the shop's own | with frozen parties and lines |
| `GET /fiscal/receipts` · `GET /fiscal/receipts/:id` | `fin.view` or the shop's own | `?orderId=` narrows to one order |
| `POST /fiscal/receipts/:id/cancel` | `fin.invoice` | cancellation receipt; `reason` required |
| `GET /fiscal/journal` | `fin.view` | recomputes the register: `{ ok, documents, problems, beforeRegister }` |
| `GET /receivables/aging` | `fin.view` | 0–30 / 31–60 / 61–90 / 90+, and `dso` (days of the last 90 days' invoicing still owed; null without invoices) |
| `GET /team` | `adm.users`, `ord.view` or `log.view` | |
| `GET /privacy` · `GET /terms` | — | public HTML pages, Albanian first (`?lang=en`: English first), naming `OPERATOR_*` |
| `POST /legal/accept` | the Owner | `{ version }` must be `LEGAL_VERSION` (else 400); records it on the workspace; staff and shops 403. `/me` carries `terms: { version, accepted, acceptedAt }` for the Owner; `POST /auth/signup` takes `acceptTerms: true` |
| `GET /ops/clients` | operator, else 404 | every company: plan, `state`, `coveredUntil`, `openInvoice`, staff/shops/orders in 30 days; `payTo` (bank details); runs the billing pass first |
| `PATCH /ops/clients/:id` | operator | `{ price?, trialEndsOn?, paidUntil?, staffLimit?, note? }` (dates `YYYY-MM-DD`; `staffLimit` a whole number, `null` = no limit); a first price with no trial and nothing paid starts today; issues the invoice when it is due within 7 days |
| `GET /ops/invoices` · `POST /ops/invoices/:id/paid` · `POST /ops/invoices/:id/void` | operator | `?workspaceId=`; paid `{ paidOn? }` covers the workspace to the invoice's period end; void `{ reason }` (required); not open → 409 `NOT_OPEN` |
| `GET /billing` | the Owner (staff 403) | `{ subscription, invoices }` (voided left out; `subscription.staff` / `staffLimit`). `/me` carries `billing` for everyone in a paying workspace (the invoice only for the Owner) |
| any write in a workspace whose invoice is 14+ days late | — | 402 `SUBSCRIPTION_LOCKED`, except `/auth/*`, `/push/*`, `/errors`, `/legal/*`, `/ops/*` (`auth.ts → authenticate`) |
| `POST /errors` | — | the app reports a crash: `{ message, stack?, path?, version? }` → 202; the signed-in login is attached when the token is valid; 30 per IP per 10 min (`TOO_MANY_REPORTS`) |
| `GET /ops/errors` · `POST /ops/errors/:id/resolve` | operator (`OPERATOR_EMAILS`), else 404 | open errors newest first (`?all=1`: fixed too), with company and login; resolve = "Mark fixed", reopened when it happens again |
| `POST /auth/forgot` | — | `{ email }`: emails a 30-minute link when that email has a login; the same `{ ok: true }` either way; `MAIL_OFF` when the server sends no email; counted by the sign-in lockout; one address gets at most 3 emails in 15 minutes |
| `GET /auth/link/:token` · `POST /auth/link/:token` | — (the link) | GET: `{ purpose: 'reset' \| 'invite', name, email, workspace }`; POST `{ password }` sets it, accepts waiting invites and signs in (like `/auth/login`); `LINK_INVALID` when expired or used |
| `POST /members/:id/invite` | `adm.users` or `ord.approve` | sends a staff or shop login's invite again (a new link, the old one ends); staff only for a role you may give (403); `ALREADY_JOINED`, `MAIL_OFF` |
| `POST /team` · `PATCH/DELETE /team/:id` · `POST /members/:id/reset-password` | `adm.users` | A full plan refuses `POST /team` and turning a disabled login back on: 409 `STAFF_LIMIT`. `POST /team` (and `POST /businesses/:id/contacts`) answer `invited` / `emailed`: with email on and no password typed, an invite email instead of `tempPassword`; an email that has a login outside this workspace → 409 `EMAIL_IN_USE`; a disabled member is re-enabled. Not the Owner: only a member (and a role to give) whose grants the caller all holds, else 403 (a General Manager can't create, reset, re-role or disable a Finance login). `POST` (when inviting a driver) and `PATCH` take `{ zones: [city…] }`, a driver's delivery zones: Owner only (403), drivers only (400); `GET /team` returns `zones` |
| `GET /analytics/dashboard` | `fin.view` | revenue, margin, receivables |
| `GET /activity` · `/deliveries` | staff | activity: staff without `adm.audit` get only their areas; deliveries: order totals and shop names, which every staff role's `ord.view` covers (drivers collect cash) |
| `GET /roles` | signed in | the permission catalog |

The order pipeline, stock and money rules for these endpoints:
[`../ARCHITECTURE.md` §2.4](../ARCHITECTURE.md#24-the-order-pipeline-the-spine).

`GET /analytics/dashboard` gives `revenue` with VAT and `revenue_net` without
it. `gross_margin` is (net sales − cost) / net sales in %: cost prices are
entered without VAT, and each order line comes out of the VAT rate it was
sold at. A product without a cost counts at 60% of its net price. Both count
only what was sold: units given back at delivery (`order_returns`) and orders
whose invoice a credit note cancelled are left out. `on_time_delivery` compares
the delivery's day in the workspace's time zone with the promised day.

`GET /orders` gives each line's `returned` (units given back at delivery) and
each order's `invoice_cancelled`, so the app's revenue matches. An invoice's
`overdue` and the receivables aging use the workspace's day, not UTC.

## Inspect the database

It is one SQLite file (`data/magazin.db`, WAL mode, so it is safe to read
while the server runs).

- **Browser:** <http://localhost:3001/_db> while the API runs. Tables, read-only
  SQL (Ctrl+Enter), auto-refresh. It is local-only, with secrets redacted.
- **Terminal:** `npm run db:tables`, `npm run db:dump orders 5`, `npm run db:watch order_events 1`.
- **GUI:** DB Browser for SQLite, the VS Code SQLite extensions, TablePlus or
  DBeaver. Open the file, and don't delete the `-wal`/`-shm` files while the
  server is up.

## Test logins

The API tests' fixture (`test/fixture.ts`, the Spanish "Leon Distribució" workspace) uses password `demo1234`:

| Login | Email |
|---|---|
| Owner | `owner@leon.es` |
| Manager | `marta@leon.es` |
| Finance | `nuria@leon.es` |
| Warehouse | `sergi@leon.es` |
| Driver | `andreu@leon.es` |
| Shop | `orders@barcremat.com` |

The Kosovo demo's logins are listed by `npm run demo:kosovo` and in
[`../CLAUDE.md`](../CLAUDE.md#commands). Production setup:
[`../docs/DEPLOY.md`](../docs/DEPLOY.md).
