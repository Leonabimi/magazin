# Security: deliver-own-orders

2026-11-12 · Code review, round 1 of the uncommitted change on `autonomous` against `dc1f118`: `backend/src/routes/orders.ts` (the check in `POST /orders/:id/deliver`), `backend/test/deliver-own.test.ts`, `src/prototype/outbox.ts`, `src/prototype/screens/employee-shell.tsx`, and the doc changes. I also re-read every other route that can change a delivery's money, returns or empties.

## Summary

- **SEC6 is fixed for every order that has a driver.** Another driver, a Warehouse login or the General Manager now gets `403 NOT_YOUR_DELIVERY` before anything is written. That closes all three of SEC6's attacks (fake delivery, fake returns, invented cash) on those orders.
- No other route reaches the same effect. Returns, empties, payments, cash, van sales, order edit and cancel are either other people's permissions or scoped to the caller's own data. No API can clear a driver from an order.
- What is left is low only: an order with **no** driver can still be delivered by any `log.view` login (SEC16); the assigned driver can still type too much cash (SEC17, the D3 residual); and the tests could cover more (SEC18).
- Tenant isolation holds (404 before 403), and the 403 shows nothing the caller can't already read. No packages changed, so `npm audit` wasn't needed.

## Code review (round 1)

New IDs start at SEC16 so they don't collide with SEC1–SEC15 in `../client-readiness-roadmap/security.md`.

### SEC6 · medium · Fixed (for orders that have a driver)

- Where: `backend/src/routes/orders.ts:518-520`.
- The check runs after `loadOrder` (tenant and shop scope, 404), after the replay shortcut (line 512, which still needs `o.driver_user_id === req.auth.userId`, so it can't be used to get around the check), and after `assertStage`. It runs before the cash parse and before the `tx`. A refusal therefore writes nothing: no delivery row, payment, credit note, return, empties movement, shop credit, receipt or event.
- `log.assign` is in the Owner's grants only (`permissions.ts`). Roles are built in and can't be changed (`permsFor` reads `ROLE_GRANTS`), so no one can give themselves `log.assign`.
- The three attacks, re-checked:
  1. **Fake delivery by driver B or Warehouse:** refused, 403.
  2. **Fake returns or `exception: 'refused'` by B:** refused. `recordReturns` runs inside the `tx` after the check.
  3. **Invented cash by B or a warehouse picker:** refused. `creditOverpaid` runs inside the `tx` after the check.
- The General Manager holds `log.view` but not `log.assign`, so they are refused too. That matches D2 and `ARCHITECTURE.md`.
- **D3 (no cash cap): it leaves none of SEC6's three attacks open on an assigned order**, because each one needs a login other than the assigned driver. What's left is covered by SEC16 and SEC17 below.

### Other routes that touch a delivery: no other path found

| Route | Guard | Can a non-assigned driver or Warehouse reach the same effect? |
|---|---|---|
| `POST /returns/:id/receive` | `inv.receive` | No. It only records that the warehouse checked goods already returned at a delivery. It creates no credit note; the credit note is issued in `/deliver` (`returns.ts:77`). |
| `POST /empties/adjust` | `inv.receive` (Warehouse holds it) | Warehouse can correct any shop's empties balance. This is the existing, intended count correction, not tied to an order, and logged in activity. It isn't new and isn't a delivery path. |
| `POST /invoices/:id/payments`, `/payments/:id/undo` | `fin.payment` | No. Drivers and Warehouse don't hold it. |
| `POST /cash/mine/handover` | `log.view` | No. It only touches the caller's own count (`req.auth.userId`). |
| `POST /cash/drivers/confirm` | `fin.payment` | No. |
| `POST /van/sales` | `log.van` | No. The load must be the caller's own (`van.ts:277`, `driver_user_id = auth.userId`), and it creates a new order that is already delivered, not someone else's. |
| `PATCH /orders/:id` | `ord.create` | No. Drivers and Warehouse don't hold it, and the order must be `pending` or `approved` (`orders.ts:301`). |
| `POST /orders/:id/cancel` | `ord.approve` | No. A `delivery` order answers `WRONG_STAGE` (`orders.ts:574`). |
| `POST /orders/:id/assign-driver` | `log.assign` | Owner only. |
| `POST /fiscal/receipts/:id/cancel`, `/invoices/:id/void`, `/businesses/:id/credit/*` | `fin.invoice` / `fin.payment` | No. |

**Can someone clear a driver to take an order?** No. The only writes to `orders.driver_user_id` are `autoAssignDriver` (`dispatch.ts:64`, sets a driver), `assign-driver` (sets an active or invited driver, never null), `/deliver` (line 525, keeps the driver or sets the caller) and the van sale insert. Disabling a driver (`DELETE /team/:id`, `PATCH /team/:id status`) or a driver deleting their own login (`routes/auth.ts:311-315`) keeps the assignment. Such an order then waits for the Owner, which fails safe. Changing a driver's role keeps the assignment to that same person, so it adds no new person who can deliver.

### SEC16 · low · an order with no driver can be delivered by any `log.view` login

- Where: `orders.ts:518` (`o.driver_user_id &&`) and `orders.ts:524`.
- How such an order comes to exist: `/pick` (`inv.adjust`, Warehouse or Owner) when the workspace has **no active driver** at that moment (`dispatch.ts:49`: none set up yet, all disabled, or all still `invited`), or an order left at `delivery` with no driver from before driver zones (PR #85).
- Attack:
  1. A workspace's only driver is disabled or hasn't accepted the invite yet.
  2. A Warehouse login picks an order. No driver is assigned.
  3. The same Warehouse login (or the General Manager, or any driver) calls `POST /orders/<id>/deliver` with `returns`, `exception: 'refused'` or a high `cashCollected`.
  4. Credit notes go into the sealed register and/or shop credit is created.
- Why only low:
  - It needs a workspace with no active driver.
  - The deliverer becomes the order's driver, so the delivery record, the order event and the cash count all name the same person. SEC6's "the wrong driver gets blamed" doesn't happen.
  - The Owner sees the order as "ready to dispatch" on the board until it moves on.
- Fix (optional, see Decisions needed): take over an unassigned order only for `role === 'driver'` logins and the Owner: `if (!o.driver_user_id && req.auth.role !== 'driver' && !req.auth.perms.has('log.assign')) throw new ApiError(403, 'NOT_YOUR_DELIVERY', …)`. Add a test where Warehouse is refused on an order with no driver.

### SEC17 · low · the assigned driver can still invent cash (the residual of D3)

- Where: `orders.ts:521` and `548` (no cap on `cashCollected`; above what is due becomes shop credit).
- Attack: assigned driver A, colluding with the shop, types €1,000 instead of €100. The shop gets €900 of credit at once, and A's count expects €900 more than A hands over.
- Why low: the shortfall lands in A's own count under A's name, and Finance confirms counts daily (`cash.ts`). The phone already warns before confirming. The window is the time between the delivery and the evening count, if the shop's credit is applied to a new invoice in that time.
- Fix: as D3's undo says, refuse cash above what is due unless `allowCredit: true` is sent, accepting older queued deliveries (`deliveredAt` before the release) without the flag. Do it in its own change, as D3 decided.

### SEC18 · low · test gaps on the refusal

- Where: `backend/test/deliver-own.test.ts`.
- Missing:
  1. A **General Manager** case: `marta@leon.es` holds `log.view` but not `log.assign`, and is the third role the check refuses. Today nothing proves it.
  2. `traces()` counts only deliveries, payments and `delivered` events. A refused request that sends returns and cash should also show 0 rows in `order_returns`, 0 credit notes on the order's invoice, 0 `empties_movements` for the order and an unchanged shop credit. Today that holds only because the check comes before the `tx`; a later refactor that moves `recordReturns` above the check would pass the current test.
  3. (Optional) The Owner's delivery keeps `driver_user_id` = Andreu (D5).
- Fix: add the GM test and widen `traces()` to those tables.

### Tenant isolation and what the 403 reveals

- Another workspace's order answers **404** from `loadOrder` (`orders.ts:190-197`) before the 403. The test proves it with the other workspace's **Owner**, who holds `log.assign`, which is the strongest case.
- A shop login has no `log.view`, so it gets `403 FORBIDDEN` from `requirePerm` before any lookup and learns nothing about the order.
- The 403 body is `{ code: 'NOT_YOUR_DELIVERY', message: "this delivery is another driver's" }`, with no details. It doesn't name the driver. Every login that can reach this check holds `ord.view`, and `GET /orders` already shows them each order's stage and driver, so the refusal reveals nothing new. The same goes for the `WRONG_STAGE` a non-assigned caller gets on a delivered order.
- Race: `loadOrder`, the check and the `tx` run synchronously with no `await` between them. An Owner reassigning the order at the same moment can't slip between the check and the write.

### Already known, still open, not caused by this change

- **SEC13 (low, accepted risk):** a General Manager (`adm.users`, and `mayManage` covers drivers) can reset a driver's password (`team.ts:149`) and sign in as that driver, then deliver that driver's orders. It is logged as `team.password_reset` (warning) and the driver notices at their next sign-in. This is the one way left for a non-Owner to act as the assigned driver.
- **D5:** when the Owner delivers driver A's order, the delivery record names A while the cash payment is `recorded_by` the Owner. This is SEC6's mismatch, limited to the one person who may reassign. The order event names the Owner. Acceptable as decided. If Leon wants the records to agree, take D5's option B.

## What's done well

- The check is in the one place every delivery passes through, ahead of the transaction, with a stable code. A refusal can't leave half a delivery behind.
- The order of the checks is right: tenant 404 first, then the stage, then ownership. The replay shortcut still needs the caller to be the stored driver, so it can't be used to get around the check.
- The phone treats 403 as final (`outbox.ts:111-114`, `retryLater`). A refused delivery holding cash, returns or empties is kept in "couldn't be sent" with its reason, so cash collected at the door still reaches Finance and isn't silently dropped or retried forever.
- `log.assign` is the only bypass, and it can't be granted to anyone but the Owner.
- The test proves a refused request writes nothing and checks the cross-tenant 404 with a `log.assign` holder.

## Decisions needed

**SEC16: who may take an order that has no driver?**
- (a) Keep D2: any `log.view` login, and the deliverer becomes its driver.
- (b) Only `role === 'driver'` logins and the Owner. Warehouse and the General Manager are refused with `NOT_YOUR_DELIVERY`.
- (c) Nobody but the Owner: an order with no driver must be assigned first.
- **Recommended: (a) for now, with (b) when the next change touches this route.** (a) is safe enough: the order is only unassigned when the workspace has no active driver, and the record names the person who delivered it. (b) closes the last Warehouse path to cash and credit notes. Its cost is a small company where the warehouse worker also drives without a driver login. Run it past Leon before choosing (b). (c) would block deliveries in a workspace that hasn't set up drivers yet.

## Handoff

- **Orchestrator:**
  - add SEC18's tests: the General Manager is refused, and a refused delivery leaves no `order_returns`, credit note, `empties_movements` row or shop credit;
  - put the SEC16 question in `decisions.md` (recommended: keep D2 now);
  - SEC17 stays with D3's undo plan for its own change.
- Nothing here blocks the commit: SEC6 is closed for every assigned order, and no new path was opened.
- I didn't probe the API: no server was running on `localhost:3001`, and the review relies on reading the code plus the CI gate in `README.md`. No packages changed, so I didn't run `npm audit`. I changed no code and committed nothing.
