# Review: deliver-own-orders

2026-11-12 · uncommitted change on `autonomous` against base `dc1f118` (9 modified files + `backend/test/deliver-own.test.ts`), including the test file as edited during the review (GM and reassignment cases added).

## Summary

The server check is correct and placed in the right order: an idempotent re-send first, then `WRONG_STAGE`, then `NOT_YOUR_DELIVERY`, all before `tx()`, so a refusal writes nothing. The outbox never retries a 403, and the driver's phone keeps a refused delivery that held cash. One caller was missed: `npm run demo:kosovo` delivers every history order as a random driver, so it now stops with a 403 on almost every run. The General Manager and Warehouse still see a "Mark delivered" button that the server now refuses, and the message they get is wrong for them. D3 (no cash cap yet) is sound for now.

## Round 1

### Must fix

**M1. `npm run demo:kosovo` now fails: it delivers as a random driver** (`backend/src/demo-kosovo.ts:192`)
- What's wrong: the history loop delivers with `randomInt(2) ? driver1 : driver2`. `/pick` (line 191) has already given each order a driver by zone (`dispatch.ts → autoAssignDriver`): Valon for Prishtinë, Fushë Kosovë and Mitrovicë, Fatos for Prizren, Pejë and Gjakovë, and the less busy one for Ferizaj and Gjilan.
- Failure: for a Prizren order picked for Fatos and delivered with `driver1` (Valon), the server answers `403 NOT_YOUR_DELIVERY`, `call()` throws (line 83), and the script stops halfway, leaving a partial workspace. There are about 40 delivered orders and each has about a 50% chance of a mismatch, so practically every run fails. This is the demo Leon uses (magazin-run, `e2e/shot.mjs`, the friends test server). Line 259 is safe only because Market Liria is in Prishtinë, which is Valon's zone.
- Fix: deliver as the driver the pick chose. Keep the pick's answer and choose the token by `order.driver_user_id`, for example:
  ```ts
  let by = driver1
  // …
  ['delivery', async () => { const r = await call('POST', `/orders/${id}/pick`, warehouse); by = r.order.driver_user_id === driverIds[1] ? driver2 : driver1 }],
  ['delivered', () => call('POST', `/orders/${id}/deliver`, by, { … })],
  ```
  At line 259, do the same instead of relying on Liria's zone. To verify, run it once against a scratch database: `DATABASE_PATH=$TMPDIR/demo.db SIGNUP=open npm run demo:kosovo`. CI doesn't run this script, which is why the gate stayed green.

### Should fix

**S1. The General Manager and Warehouse are offered "Mark delivered", get refused, and are told something untrue** (`src/prototype/screens/employee-shell.tsx:96-103`, `:299`; `src/prototype/screens/order-detail.tsx:103`, `:134-137`, `:178`)
- What's wrong: `canAct` in the order drawer ignores the role. A GM sees every order past "pending" under **Completed** (`myDone`, line 54), and Warehouse every order past "picking". Opening one that is out for delivery shows **Mark delivered** (`actionLabel`). Before this change it worked. Now the server refuses it, and the new branch shows "This delivery is now another driver's."
- Failure: the GM opens ORD-30157 (Valon's stop) from Completed and taps **Mark delivered**. The warn toast says "This delivery is now another driver's." Nothing was reassigned and the GM is not a driver, so the message is false. This also goes against the roadmap's CAC2 ("the screen does not show the action"). Nobody loses cash, because the Proof tab is driver-only (`order-detail.tsx:85`), so `kept.cash` is 0 and nothing reaches "couldn't be sent".
- Fix (pick one, the first is better):
  1. In `employee-shell.tsx:299`, don't offer the step when the server will refuse it: pass `onAdvance={open.stage === "delivery" && me.role !== "driver" && !can(user, "log.assign") && (open.driver || open.driverId) ? null : advance}`. If the drawer should still allow delivering a stop with no driver, keep it for that case only.
  2. At least, in the `NOT_YOUR_DELIVERY` branch, when `me.role !== "driver"`, show a new text such as "Only the order's driver or the Owner can confirm this delivery." (with Albanian) instead of "now another driver's".
  - Add a `staff-flows.test.tsx` case: a manager opens a `delivery` order that has a driver and sees no **Mark delivered**, or sees the right message. Add one line to APP-GUIDE's General Manager and Warehouse sections, too.

**S2. No test proves that a queued delivery refused with 403 leaves the queue for "couldn't be sent" and isn't sent again** (`src/prototype/outbox.test.ts:74-81`)
- What's wrong: R5-AC6 (and D4's reasoning) relies on `retryLater` treating 403 as final. The only new outbox test checks `whyUnsent`'s wording. The flush path is covered by a 404 case, but nothing stops a later change from adding 403 to `retryLater`, next to 401. An "auth-like" edit like that is plausible.
- Failure: if someone writes `s === 401 || s === 403` in `retryLater`, a reassigned stop's delivery would be retried every 30 s forever, its cash never listed, and every test would still pass.
- Fix: add a test beside the 404 one. `api.post` rejects with `new ApiError(403, 'NOT_YOUR_DELIVERY', "this delivery is another driver's")`; after `flushOutbox()`, `queued()` is `[]`, `unsent()[0].error.code` is `'NOT_YOUR_DELIVERY'`, and the toast is "O1 is now another driver's delivery. The €20.00 you collected wasn't recorded: hand it to Finance." A second `flushOutbox()` makes no `post` call.

### Consider

**C1. D5 isn't pinned by a test** (`backend/test/deliver-own.test.ts:94-98`). "The Owner may mark any delivery done" checks only the stage. D5 says the order and the delivery record keep the assigned driver. Add `expect(driver_user_id).toBe(andreuId)` and `deliveries.delivered_by === andreuId`, so a later "reassign to the deliverer" change is a decision, not an accident.

**C2. The refused-driver trace doesn't count returns or credit notes** (`deliver-own.test.ts:50-55`, `:57-63`). The request sends `returns`, but `traces()` counts deliveries, payments and events only. Add `order_returns` and `credit_notes` counts for that order. R5-BR5 names both. The code is safe today because the throw comes before `tx()`, so this only guards against a future move of the check.

**C3. A stop with no driver can still be delivered by Warehouse or the GM, who then becomes its "driver"** (`backend/src/routes/orders.ts:518`, `:524`). This is R5-BR2 as written, and it is rare: `/pick` always assigns while any driver is active. Once it happens, though, the warehouse picker's cash shows in a "driver" count. If Leon wants it tighter, allow the no-driver case only for `role_key = 'driver'` or `log.assign`. Not a bug in this change. It's noted under Decisions needed.

**C4. What the driver is told after a reassignment** (`src/prototype/outbox.ts:82`). Suppose driver A confirmed offline, then the Owner gave the stop to B. A's phone says "is now another driver's delivery" and "hand it to Finance". The goods may already be at the shop, though, and the order is still "out for delivery" on the server. Someone (B or the Owner) still has to confirm it, and nothing says so. You could add "Tell the Owner" to the reason, or a line in APP-GUIDE's Dispatch section: "a stop you move while its driver is offline may come back as 'couldn't be sent' on their phone; mark it delivered from Orders."

**C5. `ApiError` used directly** (`orders.ts:9`, `:519`). This follows `SIGNUP_CLOSED`, so it's fine. If a third coded 403 appears, a `forbidden(m, d, code)` overload in `util.ts` would keep the codes in one place.

**C6. The README's build order is slightly off** (`docs/features/deliver-own-orders/README.md`, Build order step 2). It says "existing tests that delivered as the wrong driver are moved to the assigned one", but no existing test file changed. The API suite passes as it is, so none needed moving. Reword it so Leon doesn't look for a change that isn't there.

### Checks asked for in the task

- **Every caller of `POST /orders/:id/deliver`.**
  - The driver portal (`employee-shell.tsx` → `api.advanceOrder`) shows only the driver's own stops and unassigned ones (`mine`, line 52), which the server allows.
  - The Owner's Orders screen (`app.tsx:537-542`) holds `log.assign`, so it is never refused.
  - Dispatch (`deliveries.tsx`) only assigns drivers; it never delivers.
  - The offline outbox (`outbox.ts:145`) sends as the login that recorded the delivery (`by`), which is the driver.
  - Van sales use `/van/sales`, not `/deliver`. Unaffected.
  - Missed: `demo-kosovo.ts` (M1), and the GM and Warehouse drawers (S1).
  - `e2e/seed-data.spec.js:138-139` was already broken: it assigns as the manager, which gets 403. Its magazines have one driver, so the delivery still goes to the right person. fix/phase-b rewrites it.
- **The order of checks.**
  - Idempotent replay (`orders.ts:512`), then `assertStage` (515), then the driver check (518), then cash validation and `tx()`.
  - Correct: a stop delivered by its new driver comes back to the old driver's outbox as `WRONG_STAGE` "already delivered by someone else", not as a 403. The test/e2e-full-flow spec ("no signal: … refused after it was confirmed offline") depends on exactly this order and keeps passing.
  - The handler has no `await` between `loadOrder` and the end of `tx()`, so a reassignment can't land between the check and the write.
- **The 403 is never retried.**
  - `retryLater` (`outbox.ts:111-114`) retries 0, 401, 408, 429 and 5xx only, so a 403 goes to "couldn't be sent".
  - Older app builds use the same rule, so a phone that isn't updated also keeps the delivery. It shows the server's English message through `t(e.message)`, which the new Albanian key covers once the bundle updates.
  - A test that locks this in is missing (S2).
- **The GM's and Warehouse's paths.** The server refuses them; `deliver-own.test.ts:65-73` covers both. The app still offers them the button (S1).
- **Refusals in tests.** Another driver, Warehouse and the GM get 403, nothing is written, and the old driver is refused after a reassignment. The assigned driver, the Owner and an unassigned stop succeed, the re-send replays, and another workspace gets 404.
- **Albanian.**
  - The three new keys exist (`i18n-sq.ts:2040-2042`). The wording is natural, and the server message is capitalised with a full stop, like `"unknown driver"`.
  - I couldn't run `i18n-check` (see below). By reading, every new `t()` text has its key.
- **Docs.**
  - APP-GUIDE (Driver), ARCHITECTURE (the invariant and the retry rule in §5.8) and backend/README (the 403 row and the `/deliver` row) are all true for the server.
  - APP-GUIDE doesn't say that the GM and Warehouse can no longer mark a stop delivered (part of S1).
  - ARCHITECTURE's outbox paragraph (around line 482) still names only "delivered meanwhile" as a refusal. Optional.
- **Merge conflicts with the unmerged PRs.** The branches exist locally, and `git diff dc1f118 <branch>` worked.
  - `fix/phase-b` (#88):
    - `src/i18n-sq.ts` will conflict for certain: both append right after `"Save zones"` at the end of `SQ`. Keep both blocks.
    - `orders.ts` is clean: #88's `signedBy`/`deliveryNotes` lines go two lines below the new check.
    - `outbox.ts`, `employee-shell.tsx`, `staff-flows.test.tsx`, `outbox.test.ts`, the READMEs, ARCHITECTURE and APP-GUIDE all touch different lines.
    - #88 also changes `mine` to compare drivers by login id (`drivenByMe`), which suits this change.
  - `feat/remove-tiers` (#94): no overlapping lines. In `demo-kosovo.ts` it edits `SHOPS`, the shop loop and a promotion, away from line 192, so M1's fix won't conflict.
  - `test/e2e-full-flow` (#95):
    - `docs/APP-GUIDE.md` edits line 570, one unchanged line below this change's line 568. That probably merges cleanly, but check it.
    - Its flow specs deliver as the assigned driver after `assign-driver` (e.g. the push spec delivers as Valon after moving the stop to him), so the new check doesn't break them.
- **D3 (no cash cap).** Sound for this change.
  - All three SEC6 attacks need someone other than the assigned driver, and those are now refused.
  - What's left is the assigned driver's own typo or collusion with a shop. The phone flags the typo before confirming. The excess sits in that driver's own cash count as a shortfall, so Finance's evening count catches it.
  - Refusing excess cash without `allowCredit` now would strand deliveries already queued by phones on the current app.
  - Build the cap with the grace period D3 describes, before paying clients (R5-BR3/AC5 stay open).

### Gate

- `npm run typecheck:all`: passes (app, strict list, API).
- `npm run lint:all`: blocked before running. ESLint stops with `EACCES` on `/home/aleandro/Desktop/magazin/.pnpmfile.cjs`, the sandbox's placeholder file, as the README noted. `i18n-check` and `docs-check` didn't run as a result, and my shell may not run them on their own. The orchestrator ran them by hand, with 0 missing.

## What's done well

- The check sits after `assertStage` and before `tx()`. Every refusal writes nothing, and the outbox's "already delivered" path keeps its precise wording.
- The 403 and its code follow an existing precedent (`SIGNUP_CLOSED`), and the app branches on `code`, not on the message.
- Online, a `NOT_YOUR_DELIVERY` reuses the `WRONG_STAGE` handling, so a refused delivery with cash, returns or empties is never lost.
- The API tests read the database back (stage, deliveries, payments, events, `recorded_by`), not just the status code. The reassignment test is exactly the dispute SEC6 describes.
- The docs changed in the same change, and they are true for the server.

## Decisions needed

- **C3**: should a stop with no driver be deliverable by Warehouse or the GM (who then becomes its driver), or only by a driver or the Owner? R5-BR2 says "any `log.view` login, as today". That is fine to ship, but it's Leon's call whether to tighten it later.
- **S1**: should the GM and Warehouse lose the button for a stop that has a driver (recommended, per CAC2), or only get a correct message?

## Handoff

For the orchestrator:
1. Fix M1 in `backend/src/demo-kosovo.ts`, and run the demo once against a scratch `DATABASE_PATH`.
2. Fix S1 in `employee-shell.tsx` (hide the step, or give the right message), with a `staff-flows.test.tsx` case and a line in APP-GUIDE.
3. Add the S2 outbox test.
4. Optionally do C1 and C2 (two assertions each) and the C6 README wording.

Then rerun the gate: `npm run lint:all` outside the sandbox, or the three steps by hand, then `npm run typecheck:all` and `npm run test:all`. Round 2 checks M1, S1 and S2.
