---
name: magazin-domain
description: The Magazin business rules in one page — roles, the order pipeline (pending → approved → picking → delivery → delivered), stock reservations, invoices, credit notes, payments, returns, driver cash, promotions and shop prices, Kosovo VAT/fiscal rules. Use before changing or debugging anything that touches orders, stock, money, invoices or who may do what, instead of reading ARCHITECTURE.md whole.
---

# Magazin domain in one page

Deeper detail: `ARCHITECTURE.md` (§2.4 pipeline, §2.7 prices, §2.8 returns,
§2.8b cash, §4 invariants), `docs/FISCAL.md`. Read only the section you need:
`grep -n "^##" ARCHITECTURE.md`.

## People

| Who | Login | Can (`backend/src/permissions.ts`, `node scripts/mz.mjs perm`) |
|---|---|---|
| Owner | `member_type=owner` | everything |
| General Manager | `role_key=manager` | catalog, create/approve/cancel orders, discounts, assign drivers, team; sees credit limits but can't set them (`fin.credit`) |
| Finance | `finance` | invoices, payments, VAT books, credit limits, shop credit, count driver cash |
| Warehouse | `warehouse` | stock, receive, pick, check returns; products without purchase prices (can't see or set `cost_price`) |
| Driver | `driver` | `ord.view`, `log.view` (deliver), `log.assign`; their own door cash; a shop's details but not its money |
| Shop | `member_type=client_user` + `business_id` | holds `inv.view`, `ord.view`, `ord.create`: own orders, invoices, statement, standing orders; never cost price/supplier/notes. Every route those perms open needs a shop branch |

**Money is for `fin.view`** (`auth.ts → seesMoney`: Owner, General Manager, Finance). Warehouse and
Drivers never receive a product's `cost_price` or a shop's `credit_limit`, `balance`,
`payment_terms_days`, `credit`, `notes`, and can't set a cost (403 even unchanged).
`staff-scope.test.ts` (API tests) scans every endpoint they can read for those keys.

## The pipeline (`backend/src/routes/orders.ts`)

| Step | Who (perm) | Effect |
|---|---|---|
| place → `pending` | shop or staff (`ord.create`) | `reserved += qty`; delivery date (shops: next allowed dates, `min_order`); idempotent by `Idempotency-Key` |
| change | staff while pending/approved, shop while pending | reservation moves by the difference; unchanged lines keep their price |
| approve → `approved` | `ord.approve` | none |
| invoice → `picking` | `fin.invoice` | invoice `INV-<year>-NNNNN` (sealed in `fiscal_journal`); `balance += total` |
| pick → `delivery` | `inv.adjust` | `on_hand −= qty`, `reserved −= qty` (movements) |
| assign driver | `log.assign` | `driver_user_id` |
| deliver → `delivered` | `log.view` | `deliveries` row; returns → `order_returns` + one return credit note; then door cash → payment (≤ what is due); `deliveredAt` up to 3 days back (offline); cash above what is due → shop credit (`overpaid`) |
| cancel | `ord.approve`, from pending/approved/picking | releases reservation; the invoice is cancelled by a credit note, and whatever was already paid on it becomes the shop's credit (`credited` in the reply); never once out for delivery (`WRONG_STAGE`) |

Every transition: `assertStage` (`422 WRONG_STAGE`), `orderEvent(...)` (timeline + push), `logActivity(...)`.

## Money

- Prices are **VAT-inclusive** (`sale_price`); VAT 18 / 8 / 0 (Kosovo). Lines freeze `unit_price`, `vat_rate`, `list_price`.
- Server rounds with `money()`; app shows with `eur()`.
- Due on an invoice = `total − amount_paid − amount_credited`.
- Shop `balance` = open invoices − payments − credited returns, never below 0; every invoice/payment/return/void/cancel keeps it in step.
- **Shop credit** (`shop-credit.ts`, table `shop_credits`): money the distributor owes a shop, kept apart from `balance`.
  Gained by a return on an already-paid invoice, a paid invoice cancelled or voided, or door cash above what was due
  (a cash payment with no invoice, so the driver's count includes it). Used on a later invoice
  (`POST /invoices/:id/payments` with `method: 'credit'`, `NOT_ENOUGH_CREDIT`) or paid back
  (`POST /businesses/:id/credit/refund`, `fin.payment`). Append-only (triggers); available = sum of rows, never below 0.
  Door cash typed by mistake is taken back by a `correction` row (`POST /businesses/:id/credit/correct`,
  only from an `overpaid` row, with a reason); `cash.ts` nets corrections out of the driver's day.
- **Issued invoices are never edited.** Corrections: credit notes (`CN-<year>-NNNNN`, kind `cancel` or `return`) through `fiscal-docs.ts`. Numbers have no gaps (`counters` inside the tx).
- Consumer fiscal receipts (ATK): `fiscal-receipts.ts`, only what the consumer kept.

## Price of a line (`shop-prices.ts` → `linePriceFor()`)

Best active promotion for the quantity (by product / category / all, tier, dates; never stacked)
vs. the shop's own price or percent — the **cheaper** one wins, and the line records
`promotion_id` or `shop_price_id`. `src/prototype/promotions.ts` and `src/prototype/shop-prices.ts`
are identical copies below their header; tests enforce it — change both.

## Other flows

- Returns at delivery: credited at once; stock only moves when the warehouse checks the truck (`POST /returns/:id/receive`): refused/wrong back to stock, damaged/expired never.
- Driver cash: door cash is a payment with `order_id` + `received_on`; driver Hands over, Finance counts; a shortfall is only recorded.
- Standing orders: `runStandingOrders` every 5 min creates ordinary pending orders on delivery days; short stock → partial; nothing/shop on hold → skipped.
- Empties (crates/kegs, `returnable`, `deposit`): `empties.ts`.
- Time: "today", cut-off and months use the **workspace** time zone (`Europe/Belgrade`), not UTC.

## Tenancy

Everything filters by `workspace_id`; shops also by `business_id`. Another
tenant's id → **404**. Proven by `backend/test/tenancy.test.ts` and `exposure.test.ts`.

## Data sets

- Kosovo demo (`npm run demo:kosovo`, password `Dardania-2026`): what people see.
- Spanish fixture (`backend/test/fixture.ts`, `demo1234`): what API tests use — keep it working.
- Offline demo (`src/prototype/data.tsx`, Spanish): app fallback and the screen smoke test.
