---
name: magazin-review
description: Review a Magazin diff or PR against the bugs this codebase has actually had — tenant leaks, shop data exposure, UTC dates, money/stock drift, invoice edits, offline outbox loss, missing Albanian, missing tests. Use when asked to review, audit or check a change, branch or PR in this repo, or before opening a PR.
---

# Reviewing a Magazin change

Read the diff, not the files: `git diff main...HEAD --stat`, then
`git diff main...HEAD -- <file>` one file at a time. Open surrounding code only
where a check below needs it (`node scripts/mz.mjs outline <file>`).

Every check here comes from a bug that shipped and was fixed later
(`git log --grep audit`). For each finding, give the path that triggers it
(who calls what with which input), not just "might be unsafe".

## Server (`backend/src`)

| Check | The bug it caught |
|---|---|
| Every new SELECT/UPDATE/DELETE has `workspace_id = ?` from `req.auth.workspaceId`; another tenant's id → 404 | cross-tenant reads |
| Shop logins (`memberType === 'client_user'`) are pinned to `req.auth.businessId` **and** don't receive `cost_price`, `supplier`, `notes`. Run `node scripts/mz.mjs routes <area>`: every new route marked `shop`/`shop?` needs a shop branch in its handler or `load` helper | shops read buying prices and "pays late" notes (`exposure.test.ts`); shops hold `inv.view`/`ord.view`/`ord.create`, so a permission guard alone lets them in |
| Staff without `fin.view` (Warehouse, Drivers) get no purchase price or shop money in any reply, and can't set a cost — not even an unchanged one (a 200/403 difference lets them guess it); new readable endpoints go into `staff-scope.test.ts` | Warehouse read every purchase price; drivers read shops' credit limits and "pays late" notes |
| Every route has a guard; a role can't widen itself: team logins are created, re-roled or reset only by the Owner or someone holding all of that role's rights; per-field rights on PATCH (credit limit and terms need `fin.credit`) | a manager gave a shop login the manager role; Finance could delete shops |
| Input validated: empty names, negative/NaN quantities and money, unknown enums (`oneOf`) | empty product/business names accepted |
| "Today", months, years and payment days use `localToday(…, countryOf(ws).timeZone)`, not `today()`/`new Date()` UTC | payments 00:00–02:00 landed on yesterday |
| Multi-row writes in `tx()`; stock changes write `inventory_movements`; order changes write `orderEvent` | drift between `reserved` and open orders |
| Money paths: cancel/void/refund consider **every** invoice status (`draft`, `open`, `paid`, `void`), partial payments (`amount_paid > 0` while `open`), `amount_credited` and the shop's credit: what was paid on something cancelled becomes credit, never vanishes and never counts twice | a fully paid order could be cancelled with the money still booked; returns above what was due vanished |
| Invoices/credit notes/receipts never UPDATEd in sealed fields; invoiced order lines never change (`magazin-fiscal`) | register reports "changed after issue" |
| A state change also handles what hangs off it (void → its order; delivery → receipt lists only what was kept) | void left the order running; receipt included returns |
| New table references `workspaces(id) ON DELETE CASCADE` | delete-account 500 on newer tables |
| Error codes reused/stable; `conflict`/`unprocessable` with a CODE the app can branch on | |
| Imports keep `.ts`; no `enum`/`namespace` | server won't start |

## App (`src/`)

| Check | The bug it caught |
|---|---|
| Visible text in `t()`/`tn()`; i18n-check 0 missing; server messages and `logActivity` sentences have Albanian (`SQ_ACTIVITY`) | English left on Albanian phones |
| No local `t` | runtime crash |
| `eur`/`fmtDate`/`hm`/`matches`; `DecimalInput` for amounts | "16,80" rejected, wrong separators |
| Dates the user picks default to the **device's local** date, not `toISOString().slice(0,10)` | wrong default day after midnight |
| Network errors: 5xx/408/429/401/non-JSON are retryable, only a definite 4xx is a refusal (outbox, `api.request`) | queued deliveries with cash deleted on a 502 |
| Writes followed by `mzApp.current?.reload()`; order API calls use `apiId`, not the code | stale screens, 404s |
| New screen lazy-loaded inside `<Suspense>`; touch targets ≥ 40 px (`.btn`, `.fchip`, `.seg`) | bigger first download, mis-taps |
| `promotions.ts` / `shop-prices.ts` changed on both sides identically | app shows a price the server won't charge |

## Tests and docs

- New endpoint: happy path, the money/stock effect read back, a refused role (403), another tenant/shop (404).
- A bug fix has a test that fails without the fix.
- New file: header line + README map entry. Behavior → `docs/APP-GUIDE.md`; tables/invariants → `ARCHITECTURE.md`.
- No lowered coverage thresholds, skipped tests or `eslint-disable` without a reason.

## Output

Findings ranked by harm (money/data exposure first), each with file:line, the
triggering path and the fix. Say plainly when nothing is wrong. Then run the
`magazin-verify` gate on the branch if it hasn't been.
