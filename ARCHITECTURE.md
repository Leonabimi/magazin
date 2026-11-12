# Magazin — Architecture

How the system is built **today**. It is written for engineers and AI agents
who need to change the code. Every statement here can be checked in the files
it names. When code and this document disagree, the code wins: fix this file
in the same change.

- What each screen does, for each role: [`docs/APP-GUIDE.md`](docs/APP-GUIDE.md)
- How to work in the repo (commands, rules, checklists): [`CLAUDE.md`](CLAUDE.md)
- File-by-file maps: [`src/README.md`](src/README.md), [`backend/README.md`](backend/README.md)
- Tests: [`docs/TESTING.md`](docs/TESTING.md)

---

## 1. The system in one picture

```
 Browser / installed PWA ─┐
 Android + iOS (Capacitor)─┼─ same React app (src/) ──HTTPS──▶ Caddy ──▶ Fastify API (backend/src) ──▶ SQLite file
 Windows/macOS/Linux       │   built by Vite                   (TLS)      serves the web app at /          (WAL, daily backups)
   (Electron, desktop/) ───┘                                              and the API at /api
                                                                          │
                                                                          └──▶ FCM / APNs push (optional)
```

- **One product, three doors.** An **Owner** runs the distribution business.
  **Staff** have one of 4 roles: General Manager, Finance, Warehouse or Driver.
  **Shops** (clients) order. Everyone uses the same app and the same API.
- **One server.** A single Node process serves the built web app, the JSON
  API and the database (`Dockerfile`, `deploy/`). There is no queue, cache or
  second service. Background work runs on timers inside the same process
  (backups, standing orders).
- **Market.** Kosovo: Albanian + English UI, EUR, VAT 18/8/0, the tax id is
  called NUI. A workspace's `country` switches VAT rates and labels
  (`backend/src/countries.ts`); Spain is kept for the test fixture.

| Layer | Technology | Where |
|---|---|---|
| UI | React 19, React Compiler, TypeScript, plain CSS | `src/` |
| Build | Vite 8 | `vite.config.js` |
| API | Fastify 5 on Node 24 (runs `.ts` directly, no build step) | `backend/src/` |
| Database | SQLite via better-sqlite3 (synchronous), one file | `backend/src/schema.sql`, `db.ts` |
| Phones | Capacitor 8 (Android, iOS) | `android/`, `ios/`, `capacitor.config.ts` |
| Desktop | Electron, serves the web build from `app://magazin/` | `desktop/` |
| Deploy | Docker image (GHCR) + Caddy for HTTPS | `Dockerfile`, `deploy/`, `docs/DEPLOY.md` |

---

## 2. Backend (`backend/src/`)

### 2.1 A request, end to end

1. `app.ts` → `rewriteUrl` strips a leading `/api`, so `/api/orders` and `/orders` are the same route.
2. Security headers and CSP are set on every reply (`app.ts`).
3. The route's `preHandler` authenticates (`auth.ts → authenticate`):
   - It verifies the JWT, **then reloads the membership from the DB**. The token
     only names a membership id (`mid`). Workspace, role, shop and status come
     from the current row.
   - It refuses tokens whose `tv` (token version) differs from `users.token_version`.
     A password change or reset, or "Sign out on all devices"
     (`POST /auth/logout-everywhere`), bumps that version, which signs out every device.
   - It refuses a token ended by signing out (`POST /auth/logout` keeps its `jti`
     in `revoked_tokens` until it would have expired anyway), and a shop login
     whose membership names no shop.
   - It sets `req.auth = { userId, workspaceId, memberId, memberType, role, businessId, perms }`.
4. The permission guard runs: `requirePerm('ord.approve')`, `requireStaff`, or the
   route-specific guards `canWrite` / `finViewOrOwn`.
5. The handler runs synchronous SQL. Multi-step writes go inside `tx(() => …)`
   (`db.ts`), so they apply completely or not at all.
6. Side effects are recorded through `events.ts`:
   - `logActivity` (the activity feed / audit log)
   - `orderEvent` (an order's timeline; it also triggers push notifications, `push.ts`)
7. Errors are thrown as `ApiError` (`util.ts`: `badRequest`, `notFound`,
   `conflict(code)`, `unprocessable(code)`). Every error reaches the client as
   `{ error: { code, message, details } }`.

### 2.2 Tenancy and roles (the security boundary)

- Every business table has `workspace_id`, and **every query filters on
  `req.auth.workspaceId`**.
- Shop logins (`member_type = 'client_user'`) are also pinned to their
  `business_id`. Shops only ever see their own orders, invoices and standing
  orders. They never receive a product's `cost_price` or `supplier`, or the
  supplier's `notes` about their business, and their login can't be given a
  staff role (`PATCH /team/:id` only edits staff). `backend/test/exposure.test.ts`
  proves these.
- A cross-tenant id returns **404** (not 403), so ids can't be probed.
  `backend/test/tenancy.test.ts` proves this.
- Permissions: 25 ids in 5 groups (`permissions.ts → PERMISSIONS`), granted per
  role by `ROLE_GRANTS`. The Owner has all of them. Drivers have only
  `ord.view`, `log.view` and `log.van` (sell from the van; the General
  Manager holds it too, so they can still add drivers). `log.assign` (change a
  delivery's driver) is the Owner's alone.
- A picked order gets its driver inside the `/pick` transaction
  (`backend/src/dispatch.ts`): the active driver whose `workspace_members.zones`
  (JSON list of shop cities, compared without accents or case) include the
  shop's city, else every active driver; the fewest open deliveries wins, a tie
  by name. It writes a `driver_assigned` order event with `auto: true` and the
  reason. Only the Owner sets zones (`PATCH /team/:id`).
- Money follows the grants, not "is staff": the analytics dashboard (revenue,
  margin, receivables) needs `fin.view`. The few routes guarded only by
  `requireStaff` / `requireAuth` return nothing beyond what every staff role's
  grants already cover (the list is in `backend/README.md`).
- Staff without `fin.view` (Warehouse, Drivers; `auth.ts → seesMoney`) get a
  shop's details but not its `credit_limit`, `balance`, `payment_terms_days`,
  `credit` or the supplier's `notes` (`routes/businesses.ts`), and no product's
  `cost_price`, in any reply, the write routes' included (`routes/products.ts`).
  They can't set a purchase price either (create, edit, import → 403, even an
  unchanged value, so the hidden one can't be guessed by trying values).
  `backend/test/staff-scope.test.ts` walks every endpoint they can read and
  fails on any of those keys.
- Shops (`routes/businesses.ts`): adding or removing one, and its portal logins,
  needs `adm.users` or `ord.approve` (Owner, General Manager). An edit is checked
  per field: the credit limit and payment terms need `fin.credit` (Owner,
  Finance), every other field `adm.users` or `ord.approve`. Only fields whose
  value changes count, because the edit form sends the rest back. The app hides
  what a person can't do (`can()` in `src/prototype/session.ts`).
  `backend/test/roles.test.ts` proves these.
- Team logins (`routes/team.ts → mayManage`): the Owner manages anyone. Anyone
  else with `adm.users` may create, reset the password of, change or disable
  only a member whose role's grants they all hold, and give only such a role,
  so nobody hands themselves rights through a second login (a General Manager
  can't create or take over a Finance login). The Owner is never touched.
- One login belongs to one workspace. An invite (`POST /team`,
  `POST /businesses/:id/contacts`) for an email that already has a login is
  refused with 409 `EMAIL_IN_USE`, unless that login is already a member of this
  workspace (a disabled member is re-enabled). Otherwise whoever set that
  password elsewhere could sign in here. Logins shared before this rule keep
  working, but nobody resets or renames them from one workspace.
- Sign-up is closed in production (`SIGNUP_OPEN` in `auth.ts`). Owners are
  created with `npm run create-owner`.
- Passwords: Argon2id (OWASP minimums); old bcrypt hashes are upgraded on login.
  Signing in with an unknown email still runs one Argon2id check against a
  throwaway hash (`verifyLoginPassword`), so the response time doesn't tell
  which emails have an account.
- Sign-in attempts: 8 failures per IP+email in 15 minutes lock that pair, and
  30 failures from one IP, whatever the emails (`AUTH_MAX_IP_FAILURES`), lock
  that IP's sign-ins (`ratelimit.ts`). Password checks run off the main thread,
  two at a time (`auth.ts → verifyPasswordAsync`), so a flood of sign-ins
  can't stall everyone else's requests. "Forgot password?" emails one address
  at most 3 times in 15 minutes, whoever asks.
- Email links (`auth-links.ts`, when the server sends email, `mail.ts`): "Forgot
  password?" emails a 30-minute link, and a new staff or shop login gets a 7-day
  invite link instead of a temporary password (status `invited`, no usable
  password until it is opened). Only a SHA-256 of each token is stored, a link
  works once, and a new one ends the older ones of its kind. `POST /auth/forgot`
  answers the same for any email, so it doesn't tell which have a login.
  Opening a link (or signing in) accepts every invite waiting for that login.
  `backend/test/email.test.ts` proves these.

### 2.3 Data model (`schema.sql`)

Columns added after a table first existed are listed in `db.ts → ADDED_COLUMNS`,
which `migrate()` adds. That list is the migration log. Never edit a column's
meaning in place. Before an upgrade changes a database (a table or a column is
missing, `pendingChanges`), `migrate()` first copies it whole to
`BACKUP_DIR/pre-upgrade-<time>.db` (`copyBeforeUpgrade`, SQLite `VACUUM INTO`).

| Table | Holds | Notes |
|---|---|---|
| `workspaces` | a distributor | legal details for invoices; `country`; delivery schedule (`delivery_days`, `order_cutoff`, `min_order`); `terms_version` / `terms_accepted_at` / `terms_accepted_by` (the Owner's acceptance, `routes/legal.ts`); the subscription plan `plan_price` (0 = free), `trial_ends_on`, `paid_until`, `staff_limit` (NULL = no limit), `billing_note` (`billing.ts`); `deletion_requested_at` / `deletion_requested_by` (the Owner asked to delete it, `workspace-data.ts`) |
| `users` | a login (email + password) | `token_version` for sign-out-everywhere |
| `workspace_members` | user ↔ workspace | `member_type` owner/employee/client_user, `role_key`, `business_id` for shops, `status` (`invited` until the invite link is opened) |
| `platform_invoices` | Magazin's monthly invoices to each distributor (`billing.ts`) | `MZ-<year>-NNNN`, `buyer_json` frozen, period, `amount` (VAT incl.), `due_on`, `status` open/paid/void (+ `void_reason`), `reminded_on`; no foreign key: the operator's records outlive a deleted workspace |
| `error_reports` | server and app crashes (`errors.ts`) | one row per `fingerprint` (message without numbers or ids + first stack frame + route), `count`, `first_at`/`last_at`, `emailed_at` (hourly alert), `resolved_at`; deleted after 90 days unseen |
| `revoked_tokens` | sessions ended by signing out (`auth.ts → revokeToken`) | the token's `jti` and `expires_at`; rows go once the token would have expired |
| `auth_links` | one-time links in emails (`auth-links.ts`) | `purpose` reset/invite, SHA-256 `token_hash`, `expires_at`, `used_at`; an invite's `member_id` |
| `businesses` | shops the distributor supplies | tier, `credit_limit`, `balance` (open AR), `payment_terms_days`, `status` active/on_hold/archived |
| `products` | catalog + stock | `on_hand`, `reserved` (held by open orders), `sale_price` **VAT-inclusive**, `cost_price` **without VAT**, `vat_rate`, `par_level` |
| `inventory_movements` | every stock change | kinds: receive, reserve, release, pick, adjust, writeoff, return |
| `orders` | the pipeline row | `stage`, `channel`, totals, per-stage actor + time, `delivery_date`, `standing_order_id`, `van_load_id` (sold from a van, §2.8d) |
| `order_lines` | what was ordered | `unit_price` and `vat_rate` frozen at order time |
| `order_events` | an order's timeline | append-only; `kind` placed/approved/invoiced/picked/delivered/cancelled/edited/returned/paid/invoice_cancelled/… |
| `invoices` / `payments` | receivables | one invoice per order, created at the Finance step (`fiscal-docs.ts`: `INV-<year>-NNNNN`, parties frozen in `seller_json`/`buyer_json`, `supply_date`, `hash`); payments update `amount_paid` and the shop's `balance` (`payments.ts`); cash a driver takes at the door also records `payments.order_id` and the day it was taken; returns credited at delivery add to `amount_credited`, and what is due is `total − amount_paid − amount_credited` (never below 0); a payment booked by mistake is undone, never deleted (`undone_at`/`undone_on`/`undone_by`/`undo_reason`, see §2.8c); a payment with method `credit` is paid from shop credit (not money received); cash taken above what was due is a cash payment without an invoice |
| `shop_credits` | money the distributor owes a shop (`shop-credit.ts`) | one row per movement, never changed (triggers): + `return` / `cancel` / `overpaid`, − `applied` (with its `credit` payment) / `refund` (cash or transfer) / `correction` (door cash entered by mistake, with the `overpaid` row's payment), + `unapplied` (that `credit` payment undone); available credit = the sum, never below 0 |
| `credit_notes` | corrections to an issued invoice | `CN-<year>-NNNNN`, reason, frozen parties; `kind` `cancel` (the whole invoice, its lines copied) or `return` (only the goods given back at delivery) |
| `order_returns` | goods given back at delivery (`returns.ts`) | per line: qty, reason damaged/refused/wrong/expired, the credit note; `received_qty`/`received_at` once the warehouse checked the truck |
| `fiscal_receipts` | consumer receipts (`fiscal-receipts.ts`) | `FR-<running no>`, daily number, payload as issued, mode test/atk, status pending/fiscalized, NUIKF, QR; cancellation receipts reference the original |
| `fiscal_journal` | the fiscal register | append-only (triggers refuse UPDATE/DELETE), SHA-256 chain over each issued document; `verifyJournal()` |
| `deliveries` | proof of delivery | who signed, notes; cash at the door becomes a payment |
| `activity_log` | the workspace feed / audit log | append-only, English text (the app translates it, `tMsg`) |
| `counters` | per-workspace sequences | `ORD-30101…`, `C-001…` |
| `idempotency_keys` | replay of `POST /orders` and `POST /van/sales` | scoped to the workspace and the login |
| `van_loads` / `van_load_lines` | van sales (`van.ts`, §2.8d) | a driver's load: `status` open/back/checked; per product `qty` loaded (top-ups add) and `counted` back; sold = the load's orders; in the van = qty − sold − counted |
| `push_devices` | phone push tokens | per user, with language |
| `standing_orders` / `standing_order_runs` | repeat orders | runs: one row per delivery day handled |
| `promotions` | volume discounts | product / category / all; `min_qty`, `discount_pct`, `tiers`, dates; order lines record `list_price`, `discount_pct`, `promotion_id` |
| `cash_handovers` | a driver's door cash for one day (`cash.ts`) | `declared` at Hand over; Finance's `counted`, the `expected` total then and the `difference` (a shortfall is only recorded) |
| `shop_prices` | prices agreed with one shop (`shop-prices.ts`) | `product_id` (NULL = whole catalog), `kind` price/pct, `value`, `ends_on`; one per shop and product; order lines record `shop_price_id` when it set the price |

### 2.4 The order pipeline (the spine)

```
            ord.create            ord.approve           fin.invoice              inv.adjust              log.view
 (cart / New order) ──▶ pending ──────────▶ approved ───────────▶ picking ───────────────▶ delivery ──────────▶ delivered
   reserve stock                              creates invoice,      on_hand −= qty            deliveries row,
   (reserved += qty)                          shop.balance += total reserved −= qty           optional cash payment
        │                                                           (stock leaves)
        └─ cancel (ord.approve) from pending/approved/picking: releases the reservation, cancels the invoice by a credit note; what was paid becomes shop credit
```

| Step | Endpoint (`routes/orders.ts`) | Stock / money effect |
|---|---|---|
| place | `POST /orders` → `insertOrder()` | checks availability (`on_hand − reserved`); `reserved += qty`; idempotent via `Idempotency-Key` |
| change | `PATCH /orders/:id` | pending/approved for staff, pending for shops; the reservation moves by the **difference**; existing lines keep their price |
| approve | `POST /orders/:id/approve` | none |
| invoice | `POST /orders/:id/invoice` | creates `invoices` row (due = terms); `businesses.balance += total` |
| pick | `POST /orders/:id/pick` | `on_hand −= qty`, `reserved −= qty` |
| assign | `POST /orders/:id/assign-driver` | sets `driver_user_id` |
| deliver | `POST /orders/:id/deliver` | `deliveries` row; `returns` → `order_returns` rows and one `return` credit note (before the cash); `cashCollected` → cash payment up to what is still due, the rest a cash payment without an invoice and shop credit (`overpaid`); `deliveredAt` accepted up to 3 days back (offline phones) |
| check a return | `POST /returns/:id/receive` | refused or wrong goods: `on_hand += counted`, a `return` movement; damaged or expired: nothing (a loss) |
| cancel | `POST /orders/:id/cancel` | releases what is still reserved; cancels the invoice by a credit note and reduces the shop's balance by what was due; what was already paid becomes shop credit (`credited` in the reply) |

Each transition checks the current stage (`assertStage` → `422 WRONG_STAGE`).
Every transition writes an `order_events` row and an `activity_log` row.

### 2.5 Delivery schedule (`delivery.ts`, `routes/workspace.ts`)

- A workspace has delivery weekdays (ISO 1 = Monday), a daily cut-off and a minimum order.
- `deliveryDates(rules, now, timeZone)`:
  - the first day is tomorrow if `now` is before the cut-off, otherwise the day after;
  - the result skips non-delivery weekdays;
  - times are read in the **workspace's** time zone (`countries.ts`), not the server's.
- `POST /orders` sets `delivery_date`:
  - **Shops** must pick one of the next dates and can't go under `min_order`
    (`422 DELIVERY_DATE` / `BELOW_MINIMUM`).
  - **Staff** may give any day from today, and the minimum doesn't apply to them.

### 2.6 Standing orders (`routes/standing.ts`)

- A shop (or staff) saves "these lines, every Mon + Thu".
- `runStandingOrders(now)` runs at start-up and every 5 minutes (`server.ts`).
  - For each active standing order, when the **next** delivery day is one of its
    weekdays and that day has no run row yet, it calls `insertOrder()`.
  - Lines are capped at what is in stock: the run is `partial`, and the order's
    note says what is missing.
  - If nothing is in stock, or the shop isn't `active`, the day is recorded as
    `skipped` with a warning in the activity feed.
- The order is an ordinary pending order, so the shop can still change it before the cut-off.

### 2.7 Promotions (`promotions.ts`, `routes/promotions.ts`)

- `insertOrder()` and `PATCH /orders/:id` price each line with `bestPromo()`:
  the biggest discount among active promotions that match the product (or its
  category, or the whole catalog), the shop's tier, today's date in the
  workspace time zone, and the line quantity. Promotions don't stack.
- A line stores its `list_price`. When an order is changed, the discount is
  worked out again from that list price for the new quantity.
- The app's `src/prototype/promotions.ts` has the same code below its header (a test checks
  it), so the catalog badge, the cart and New order show the price the server
  will charge.
- **Prices per shop** (`shop-prices.ts`, `routes/shop-prices.ts`): a shop can have
  a fixed price (below the catalog price) or a percent off for a product, and a
  percent off the whole catalog; the product's own beats the whole catalog's while
  it is below the list price, and an `ends_on` in the past drops it.
  `linePriceFor()` is the one calculation everything uses (insertOrder, PATCH,
  the app's cart, catalog and New order): the best promotion for the quantity,
  the shop's rule, and the **cheaper** of the two (never both); the line records
  which one set it (`promotion_id` or `shop_price_id`, `discount_pct` either way).
  `PATCH /orders/:id` keeps a line whose quantity didn't change exactly as placed.
  The app's `src/prototype/shop-prices.ts` is identical below its header (a test
  checks it). Reading prices needs `ord.discount` (or `ord.create` for one shop);
  the report counts months in the workspace time zone.

### 2.8 Returns at delivery (`returns.ts`, `routes/returns.ts`)

- The driver records what the shop gave back, per line, on the Proof tab:
  a count and a reason (damaged, refused by the shop, wrong product, expired).
- In the delivery's transaction, `recordReturns()` writes the `order_returns`
  rows and `issueReturnCreditNote()` (`fiscal-docs.ts`) credits only those
  lines. The invoice stays valid and sealed; its `amount_credited` grows and the
  shop's balance drops. An invoice credited in full with nothing paid becomes
  `void`. The cash at the door is applied afterwards, up to what is still due.
  When the shop had already paid for what it gave back, the part of the credit
  note above what was due becomes shop credit (§2.8c).
- Stock does not move then. The warehouse counts the truck on **Returns → To check**
  (`inv.receive`). Refused or wrong goods go back into stock with a `return`
  movement; damaged or expired ones never do. A count below what the driver
  recorded is reported as missing.
- Returned returnable units are left out of the shop's empties.
- `POST /invoices/:id/void` refuses an invoice that already has returns
  (`INVOICE_HAS_RETURNS`), so nothing is credited twice.
- An order never leaves the warehouse without a valid invoice (nothing issues a
  second one). Voiding the invoice of an order still in the warehouse cancels the
  order too and releases its stock; while the order is out for delivery the void is
  refused (`ORDER_OUT_FOR_DELIVERY`); after delivery the credit note cancels what
  the shop owes.
- A consumer's fiscal receipt (`issueReceipt`, after the returns) lists only what
  they kept. When everything was given back nothing was sold, so there is no receipt.
- Revenue and margin count only what was sold: `GET /orders` gives each line's
  `returned` units and each order's `invoice_cancelled` (a `cancel` credit note
  after delivery), and both the dashboard API and `prototype/margin.ts →
  soldLines` leave those out.

### 2.8b Driver cash and the account statement (`cash.ts`, `statement.ts`, `routes/cash.ts`)

- Cash taken at the door is a cash payment with `order_id` and `received_on` =
  the day of the delivery (an offline delivery that syncs later still counts on
  its own day). A driver's day is the sum of their door-cash payments.
- **Hand over** (`POST /cash/mine/handover`) records what the driver's phone
  showed. **Finance counts** (`POST /cash/drivers/confirm`, `fin.payment`): the
  total then is stored as `expected`, and `counted − expected` as the
  difference. A shortfall is recorded and reported, nothing else (no debt).
  Cash for a day taken after its count shows as `late`.
- **Statement** (`statementOf`): every invoice (+), credit note (−) and payment
  (−) of one shop by date, the opening balance before the period, the running
  and closing balance, and today's unpaid invoices by days past due. A shop's
  login can read its own; staff need `fin.view`. Shop credit paid back is a
  debit (`refund`); credit used on an invoice is listed (`credit_applied`, its
  `amount`) but moves no balance, because that credit was already counted when
  it arose. A balance below 0 is what the distributor owes the shop: closing =
  what the shop owes − its available credit.

### 2.8c Shop credit (`shop-credit.ts`, `routes/shop-credit.ts`)

- Money the distributor owes a shop, kept in `shop_credits`: one row per
  movement, never updated or deleted (triggers; only deleting the workspace
  removes them). Available credit = the sum of the shop's rows, never below 0:
  every use is checked in the same `tx()`.
- It arises in three places: a return credit note above what was still due
  (`return`, `issueReturnCreditNote`); a paid invoice cancelled by a void or an
  order cancel (`cancel`, `issueCreditNote`: what was paid); cash at the door
  above what was due (`overpaid`: a cash payment without an invoice, with the
  order and day of the delivery, so `cash.ts` counts it).
- It is used on an invoice by `POST /invoices/:id/payments` with method
  `credit` (`fin.payment`): `applyPayment` records it like any payment (the
  invoice and `businesses.balance` move), plus an `applied` row (−) with the
  payment. It is paid back by `POST /businesses/:id/credit/refund` (`refund`, −).
  More than the shop has → `422 NOT_ENOUGH_CREDIT`.
- Door cash entered by mistake (the driver typed more than they took) is taken
  back by `POST /businesses/:id/credit/correct` (`fin.payment`, `correctOverpaid`):
  a `correction` row (−) with a required reason and the `overpaid` row's
  payment. Only from an `overpaid` row (`422 NOT_DOOR_CASH`), at most what is
  left of it (`422 CORRECTION_TOO_LARGE`) and what the shop has. The payment is
  never changed: `cash.ts` nets corrections out of the driver's day, and a day
  already counted keeps its count with `expected` and `difference` moved by the
  correction. The statement shows it as a `correction` debit. A ledger created
  before this kind existed is rebuilt by `db.ts` with every row (a CHECK can't be
  altered in SQLite).
- `GET /businesses/:id/credit` (`fin.view`, or the shop's own login, without
  Finance's notes) lists it; `GET /businesses` rows carry `credit`.
- `businesses.balance` stays what the shop owes (≥ 0). A `credit` payment is
  not money received: the driver's cash, the **Collected** figure and the
  statement's payment lines leave it out.

**Undoing a payment** (`payments.ts → undoPayment`, `POST /payments/:id/undo`,
`fin.payment`):
- A payment booked by mistake is never deleted. The row is marked undone (`undone_at`,
  `undone_on` = the workspace's day, `undone_by`, a required `undo_reason`) and stops
  counting: `invoices.amount_paid` drops (a `paid` invoice goes back to `open`),
  `businesses.balance` rises, the order gets a `payment_undone` event (delta sync,
  `amount_due`) and the activity log a `payment.undone`. A `credit` payment gives its
  credit back as an `unapplied` row (+) with that payment.
- `cash.ts` leaves undone payments out of a driver's day. The statement keeps the
  payment on its day and adds a `payment_undone` debit on the day of the undo (from
  shop credit: a line for the record that moves no balance).
- Who may (`undoBlock`, also sent per payment as `undo_blocked` in `GET /invoices/:id`
  to staff with `fin.payment`): Finance on the day the payment was recorded, the Owner
  later (`UNDO_TOO_LATE`). Door cash: until Finance counts that driver's day, for
  everyone (`CASH_COUNTED`), whatever the day. Refused: cash on a fiscal receipt that
  is not cancelled (`RECEIPT_PRINTED`), a payment on a cancelled invoice
  (`INVOICE_VOID`: it is shop credit already), cash above what was due
  (`NOT_ON_INVOICE`: corrected in the shop credit instead), twice (`409 ALREADY_UNDONE`).

### 2.8d Van sales (`van.ts`, `routes/van.ts`)

Switched off unless the server runs with `VAN_SALES=on` (`features.ts`). Off,
`routes/van.ts` isn't registered (every `/van/*` answers 404), `GET /roles`
leaves out `log.van`, and the app hides Vans and My van (`GET /health` →
`features`). Turning it off keeps the tables and any loads already made.

- **Morning:** the warehouse loads a driver's van (`POST /van/loads`, `inv.adjust`).
  The goods leave the warehouse's stock (`on_hand`, a `pick` movement with
  `ref_type 'van'`), so normal orders can't take them. Loading again before the
  count adds to the same load; a van that is back waits for its count first
  (`VAN_NOT_COUNTED`).
- **At the shop:** the driver sells from their own load (`POST /van/sales`,
  `log.van`). One transaction makes a delivered order (`van_load_id`, channel
  Manual, every stage time = the sale), issues the tax invoice in the one
  series, books the cash (above what is due: shop credit, as at a delivery),
  counts empties and, for a consumer, issues the fiscal receipt. Prices are the
  shop's own and the promotions of the sale's day (`linePriceFor`). No stock
  moves: it left the warehouse at loading.
- **Without signal** (decision 1A): the phone prices the sale the same way
  (`prototype/van.ts` with the promotions and agreed prices from `GET /van/mine`),
  keeps it (`van-queue.ts`), and prints a delivery note, not a tax invoice. The
  sale syncs later with its moment (`at`, up to 7 days): the invoice is issued
  then, with that day as the date of supply and the driver's cash day. The
  sale's own id is the `Idempotency-Key`, so a resend is the same sale.
- **Evening** (decision 2A): the driver presses Back at the warehouse; the
  warehouse counts what came back (`POST /van/loads/:id/check`, `inv.receive`).
  It goes back into stock (a `return` movement); what is short is missing,
  reported in the activity feed; the driver is not charged. A sale made offline
  before the count still syncs and takes from what was missing; a sale after
  it is refused (`VAN_CLOSED`).
- Drivers don't see shops' money: `GET /van/mine` lists the shops at or over
  their credit limit by id only, so "pay later" can warn. The cached van on the
  phone is under the `mz_cache:` prefix, so signing out forgets its prices.
- A product in a van that isn't counted yet can't be deleted.

### 2.9 Keeping apps current

- **Live polling:** `GET /pulse` returns a short version stamp built from row counts
  and `updated_at` (`routes/misc.ts`). Open apps ask every 30 s (`src/prototype/live.ts`)
  and reload only when it changes.
- **Delta sync:** `GET /orders?since=<cursor>` returns only orders with newer
  events. The client merges them by id (`api.syncOrders`), with a full reload
  every 15 minutes. Closed orders older than 400 days are left out unless `?all=1`.
  So anything that changes what an order still owes (`amount_due`, the driver's
  "To collect") writes an order event: a payment or shop credit used
  (`payments.ts`, `paid`), a cancelling credit note (`fiscal-docs.ts`,
  `invoice_cancelled`), a return (`returned`).
- **Push:** `orderEvent()` → `push.ts` notifies whoever acts next on the order,
  in their phone's language (FCM / APNs). It is off unless the server has
  credentials (`docs/MOBILE.md`).

### 2.10 Operations

- `backup.ts`: an online SQLite backup at start-up and every 24 h, keeping
  `BACKUP_KEEP` copies. A backup that fails is recorded like a crash
  (`errors.ts`), so the operator is emailed.
- `workspace-data.ts`: a workspace as a whole. "Delete workspace and account"
  (`POST /auth/delete-account` by the Owner) sets `deletion_requested_at`: the
  workspace goes 30 days later. Until then it works as before and is not
  invoiced; the Owner sees the date in a banner, can download everything
  (`GET /workspace/export`: every table of the workspace as one JSON file,
  without password hashes, tokens or keys) and can keep it
  (`POST /auth/delete-account/cancel`). An hourly job (`runScheduledDeletions`)
  deletes what is due, with the logins that belong to no other workspace.
- `create-owner.ts`, `reset-password.ts`, `demo-kosovo.ts`: run by hand (`npm run …`).
- `billing.ts` / `routes/billing.ts`: what each distributor pays for Magazin.
  The paid period ends on the later of `trial_ends_on` and `paid_until`. An
  invoice for the next month is issued (and emailed to the Owner) 7 days
  before it ends and is due the day after; one more email goes out on the first
  late day. 14 days after an unpaid due date the workspace is read-only:
  `authenticate()` answers every write with 402 `SUBSCRIPTION_LOCKED`, except
  the person's own login, push registration, error reports, the terms and the
  operator's routes. Nothing is deleted. `plan_price = 0` is free: never
  invoiced or locked. The operator sets plans and marks invoices paid on
  Platform → Clients; the Owner sees it in Workspace settings → Magazin subscription.
  `staff_limit` caps active + invited staff (not the Owner or shop logins):
  `assertStaffRoom()` refuses a new invite, or turning a disabled login back on,
  with 409 `STAFF_LIMIT` (`details: { limit, staff }`). A lower limit switches
  nobody off.
- `legal.ts` / `routes/legal.ts`: the Privacy Policy and Terms at `/privacy` and
  `/terms` (public, Albanian then English, operator details from `OPERATOR_*`).
  The Owner accepts the current `LEGAL_VERSION` once per workspace (sign-up
  checkbox, or a dialog that can't be closed in the app); a new version asks again.
- `errors.ts`: a 500 (`app.ts` error handler), an unhandled rejection or an
  uncaught exception (`watchProcess`), or an app crash (`POST /errors`, from
  `src/prototype/error-report.ts`) becomes one `error_reports` row per distinct
  error, and an email to `ALERT_EMAIL` at most once an hour per error and 10 an
  hour in all (`ALERT_MAX_PER_HOUR`). Reports from apps not signed in are kept
  (at most 100 new kinds an hour) but never emailed. The operators
  (`OPERATOR_EMAILS`, `auth.ts → isOperator`) read it on Platform → Errors
  (`routes/ops.ts`, 404 for everyone else). An operator is an Owner login with
  one of those emails. Sign-up and invites refuse those emails
  (`refuseOperatorEmail`), so only `npm run create-owner` on the server can make
  that login: nobody can claim the email first.
- `mail.ts`: email through any SMTP account (`SMTP_URL`, `MAIL_FROM`, `PUBLIC_URL`).
  Off until set; then the app keeps temporary passwords and "ask your manager".
- `routes/db-viewer.ts`: a read-only database browser at `/_db`. It is local-only
  and turned off in the Docker image (`DB_VIEWER=off`).

---

## 3. Frontend (`src/`)

### 3.1 Shape

```
main.tsx ─ mounts <ErrorBoundary><App/></ErrorBoundary> + toasts, offline banner, pull-to-refresh
  └─ prototype/app.tsx  <App>
       ├─ not signed in      → screens/login.tsx (three doors; server address on phones/desktop)
       ├─ Owner              → sidebar shell in app.tsx; routes render screens/*.tsx
       ├─ Staff (4 roles)    → screens/employee-shell.tsx (task queue for that role's pipeline step + role tools)
       └─ Shop               → screens/client-portal.tsx (dashboard, catalog + cart, orders, tracking, invoices, account)
```

- **State lives in `<App>`**: `orders`, `products`, `businesses`, `employees`, `invoices`.
  - The data is passed down as props.
  - Screens that write call the API, then `mzApp.current.reload()` (`runtime.ts`)
    to fetch fresh data. There is no client-side store library.
- **Screens load on first use** (`lazy.ts → lazyScreen`). Each lazy screen needs a
  `<React.Suspense>` around it, and the Owner shell's fallback is `.page-loading`.
- **Routing** is a `route` string held in each shell. There are no URLs per
  screen; push notifications open an order through `useOrderFromPush`.

### 3.2 Talking to the API (`src/api.ts`)

- `api.request()` adds the bearer token and throws `ApiError(status, code, message, details)`.
  - Network failure → `status 0`, `code NETWORK`.
  - A 401 on a signed-in request fires `window` event `mz:session-ended`.
- Adapters turn API rows into app shapes: `adaptProduct`, `adaptBusiness`, `adaptOrder`.
  - An order's `id` is its **code** (ORD-30157), shown and matched in the UI.
  - `apiId` is the UUID used in API calls.
- Server address: `/api` in production web builds, `localhost:3001` in dev.
  Phones and desktop ask for it at sign-in (`api.setServer`, `normalizeServer`).
  Only `https://`, or plain `http://` to a local address (`server-policy.ts`, §3.7).

### 3.3 Working offline

- `session.ts`: the signed-in user and the last-synced lists are cached per email,
  so the app opens straight into the workspace, even offline.
- `outbox.ts`: drivers can confirm deliveries without signal, with cash, empties
  and returns. They sync later with their real time; `withOutbox` shows them as
  delivered meanwhile. A delivery leaves the queue when the server accepted it
  (the driver's own delivery sent again with the same time is accepted and
  changes nothing), or answered with a definite refusal: then it moves to the
  phone's "couldn't be sent" list (`mz_outbox_unsent`) with the reason, never
  dropped, so its cash, returns and empties reach Finance; the banner lists them
  (`app-chrome.tsx`). No connection, a server or gateway error (5xx, a proxy's own
  error page), 429 or a signed-out session keep it for the next try, and only the
  person who recorded it sends it. An online delivery sends its time too, so an
  answer lost on the way replays as the same delivery.
- `van-queue.ts`: van sales without signal (§2.8d) work the same way: the van is
  cached on the phone, a sale is kept with its moment and sent later under its
  own `Idempotency-Key`; a definite refusal moves it to the "couldn't be sent"
  list (`mz_van_unsent`) with the reason and the cash to hand over.
- A phone whose storage is full makes room for a delivery or a sale by dropping
  its copies of server data, the orders and the van last
  (`session.ts → keepOnDevice`). One that still doesn't fit is never shown as
  saved: the driver is told, and the delivery stays open with what was typed.
- **Demo mode** (`VITE_DEMO=1`, `session.ts → DEMO_MODE`; off in any build
  that doesn't set it): when the API can't be reached, sign-in falls back to the seed data in `data.tsx`. The app
  tests use this to render every screen without a server. The product tour
  (`demo-tour.tsx`) uses that seed data in every build; only demo builds sign
  it in to the demo account. The seed data is the Kosovo demo company
  (`demo-kosovo.ts`: the same staff, shops and products), with two months of
  orders dated back from today and their invoices (`SEED_INVOICES`, the shape of
  `GET /invoices`), so the dashboard, charts and receivables have numbers.

### 3.4 Language and formatting

- Screens write English inside `t("…")` (`i18n.ts`). Albanian is looked up by that
  English text in `i18n-sq.ts`.
  - `tn(n, one, many)` handles counts. `tMsg()` translates activity entries
    (the server stores them in English).
- The language follows the device until someone picks one; it is fixed when
  modules load (`lang`).
- Everything visible goes through `format.ts`:
  - `eur`/`eur0` for money (Albanian money is built in, not `Intl`)
  - `fmtDate`, `dayLabel`, `hm` and `weekdayNames` for dates and times
  - `matches`/`fold` for searches that ignore accents
- Price inputs use `DecimalInput` (`screens/shared.tsx`), which accepts "16,80".

### 3.5 Platforms

- `platform.ts`: works out where the app runs: a browser, the installed PWA,
  Capacitor (`isNative`) or Electron (`isDesktop`).
- `native.ts` / `native-push.ts`: system bars, the Android back button, haptics
  and push registration.
- `pwa.ts`: the service worker and the "new version" prompt.
- Printing: `invoice-print.ts` (a hidden iframe; the `MagazinPrint` native
  plugin on phones). Exports open the share sheet on phones (`MagazinFiles`).
- Layout: one responsive CSS layout. The breakpoints are 980 px (the sidebar
  becomes a drawer) and 640 px (phone: tab bar, order cards). Touch screens
  (`pointer: coarse`) get 40 px controls (`styles/styles-responsive.css`).

### 3.6 Domain helpers worth knowing

| Module | Does |
|---|---|
| `prototype/order-parse.ts` | WhatsApp/Viber/email text → order lines (quantities, Albanian number words, typos, sizes) |
| `prototype/insights.ts` | shops that stopped ordering (silent for twice their usual gap between orders); shops near their credit limit |
| `prototype/margin.ts` | gross margin with VAT left out of both sides, on what was sold (returns and cancelled invoices left out): the dashboard tile and the product form's preview |
| `prototype/van.ts` | a van sale priced on the phone as the server prices it, what is left in the van with sales not yet sent, the delivery note |
| `screens/route-plan.ts` | delivery route: city table + nearest-neighbour + OSRM road time + Google Maps links |
| `screens/warehouse-layout.ts` | aisles from categories, bays from SKUs, serpentine pick walk |
| `prototype/barcode.ts` | barcode reading: hardware scanners, camera (native `BarcodeDetector` or lazy zxing WebAssembly, needs CSP `'wasm-unsafe-eval'`), product lookup |
| `prototype/csv.ts` | spreadsheet import (BOM, `;`/`,`/tab, quotes, accents in headers) |

### 3.7 App security

What protects the app itself, on each platform. The server's side is §2.2 and
`docs/DEPLOY.md` §9.

- **No HTML from data.** Printouts (`invoice-print.ts`, `receipt-print.ts`)
  escape every value with `esc()`, dates and numbers included. Leaflet gets
  shop names as text nodes (`leaflet-map.tsx`). Screens are React, and nothing
  uses `dangerouslySetInnerHTML`.
- **Content-Security-Policy** in every build: `vite.config.js` writes a `<meta>`
  tag from `server-policy.ts → contentSecurityPolicy()`. It allows scripts only
  from the app (plus `'wasm-unsafe-eval'` for the zxing barcode and QR code),
  `object-src 'none'`, and inline styles. `connect-src` allows any https host,
  because phones and desktop pick their server at sign-in, and http only to
  this computer. The dev server has no policy, because React Fast Refresh runs an
  inline script. The backend also sends its own, stricter header (`app.ts`).
- **Server addresses** (`server-policy.ts → serverAddressProblem`): https
  anywhere; plain http only for localhost, 127.x, 10.x (the emulator's
  10.0.2.2), 172.16–31.x and 192.168.x. `api.setServer` refuses the rest, and a
  saved address that breaks the rule is dropped.
- **Android:** `allowBackup="false"` plus `data_extraction_rules.xml`, so the
  sign-in never leaves the phone in a backup or transfer. Plain http (cleartext,
  mixed content) only in a dev sync (`MZ_DEV_HTTP=1`, `capacitor.config.ts`).
  Release builds refuse it whatever was synced (`src/release/AndroidManifest.xml`),
  are not debuggable, and are signed with the release key (`app/build.gradle`,
  `docs/MOBILE.md`).
- **Desktop:** `contextIsolation`, `sandbox`, no Node in the page. Every page
  stays on `app://magazin/` (links open outside, no new windows or
  `<webview>`), and only notifications, clipboard, full screen and the camera
  are allowed. The packaged binary has Electron's fuses set
  (`desktop/package.json → build.electronFuses`, `docs/DESKTOP.md`).

---

## 4. Invariants (break one and something real goes wrong)

1. **Tenancy:** every SQL statement on business data filters by `workspace_id`;
   shop logins also by `business_id`. Cross-tenant ids answer 404.
2. **Stock:** `reserved` equals the sum of the quantities on open orders (pending,
   approved, picking). Every change to `on_hand` or `reserved` writes an
   `inventory_movements` row in the same `tx()`.
3. **Prices** are VAT-inclusive (`sale_price`); order lines freeze `unit_price`
   and `vat_rate`. Cost prices (`cost_price`) are without VAT, so the gross
   margin compares sales without VAT (each line out of its own rate) with cost
   (`prototype/margin.ts`, `GET /analytics/dashboard`). Money goes through
   `money()` (`util.ts`) on the server and `eur()` in the app.
4. **Issued invoices are never changed.** Corrections are credit notes, every
   issued document is sealed in `fiscal_journal`, and numbers come from
   `counters` inside the issuing transaction, so there are no gaps.
5. **Stage changes** only go through the transition endpoints (each asserts the
   current stage) and always write an `order_events` row.
6. **AR:** `businesses.balance` equals the open invoice totals minus payments
   (shop credit used included) and credited returns, maintained by invoice /
   payment / undo / return / void / cancel together, and is never negative: what a
   shop paid beyond what it owes is shop credit. A payment is never deleted: one
   booked by mistake is undone (marked, with a reason) and stops counting.
7. **Shop credit:** a shop's available credit is the sum of its `shop_credits`
   rows, never below 0, and the rows never change. Payments with method
   `credit` are not money received.
8. **Retries are safe:** `POST /orders` with the same `Idempotency-Key` replays
   the stored result; `POST /orders/:id/deliver` from the person it is booked to,
   with the same `deliveredAt`, answers 200 and changes nothing. Any other
   `WRONG_STAGE` is a real refusal, which the delivery outbox keeps on the phone.
9. **Every visible text** goes through `t()` and has Albanian
   (`node scripts/i18n-check.mjs` fails CI otherwise).
10. **Data never becomes markup or script.** HTML built as strings escapes every
   value, and there is no inline script, which the Content-Security-Policy would block (§3.7).
11. **"Today" is the workspace's day** (`countries.ts → timeZone`, `localToday()`),
   never the UTC day: from midnight to 01:00/02:00 in Kosovo UTC is still
   yesterday. Overdue invoices, aging, cash days and on-time delivery all use it.
12. **Van stock:** for every van load line, sold + counted back ≤ loaded; what is in
   a van is never sold twice (`integrity.ts → van.stock`).

---

`npm run db:check` (`integrity.ts`) reads these back from a database and lists
every row that breaks one; `backend/test/integrity.test.ts` runs every money and
stock flow through the API and requires it to find nothing.

## 5. Recipes

**Add an API endpoint.**
1. Add the route in `backend/src/routes/<area>.ts`, with a `requirePerm(...)`
   guard and `workspace_id` in every query.
2. Wrap multi-row writes in `tx()`, and log with `logActivity`/`orderEvent`.
3. Add a client method in `src/api.ts` (with a type).
4. Test it in `backend/test/<area>.test.ts`, including a refusal for the wrong
   role and for another shop or workspace.

**Add a column.**
1. Add it to `CREATE TABLE` in `schema.sql` (for new databases) **and** to
   `ADDED_COLUMNS` in `db.ts` (for existing ones).
2. Expose it in the route's row shape and the app adapter.
3. Set it in `demo-kosovo.ts` if the demo should show it.

**Add a screen.**
1. Create `src/prototype/screens/<name>.tsx`.
2. Load it with `lazyScreen` from its shell, and add the nav item (sidebar and
   `TabBar` list).
3. Wrap text in `t()`, run `node scripts/i18n-check.mjs`, and add the Albanian
   to `i18n-sq.ts`.
4. Check phone and tablet sizes: `e2e/responsive-audit.mjs`. The smoke test
   (`screens.smoke.test.tsx`) picks the new nav item up automatically.

**Change what a role can do.**
1. Edit `ROLE_GRANTS` in `backend/src/permissions.ts`; it is the source of truth.
2. Keep `screens/permissions.tsx` in step, and add a test for a role that must
   still be refused.
