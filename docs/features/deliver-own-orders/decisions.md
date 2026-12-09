# Decisions: only the assigned driver delivers an order

Made by the /team run; each waits for Leon's review.

The roadmap's decisions (`../client-readiness-roadmap/decisions.md`) are all still `Review: pending`, so they are suggestions here and each one this run needs is decided again below.

## D1. Which roadmap item to build while Leon merges #88, #90, #94 and #95

- Options: A) R5 only (the delivery check); B) R5, R11 (health and backup checks) and R12 (shop import) now; C) nothing until the merges are on this branch.
- Chosen: A, by rule 2 (easy to undo) and rule 3 (smaller). This branch is at `dc1f118`, without the four PRs, and a run can't merge or fetch. R11 changes `backup.ts`, `server.ts`, `db.ts` and `DEPLOY.md`, which `fix/phase-b` rewrites; R12 is built on the shop form that `feat/remove-tiers` changes (`businesses.ts`, tier and credit limit). Building them now means building them twice. R5 overlaps #88 by three lines next to the cash check and #94 not at all in the route; the check goes above them.
- Undo: start R11 and R12 in the next run, after `npm run team` merges the new `main` into `autonomous`.
- Confidence: high
- Review: pending

## D2. Who may deliver an order (R5; roadmap D1)

- Options: A) the assigned driver, or a login holding `log.assign` (the Owner); anyone else gets `403 NOT_YOUR_DELIVERY`; an order with no driver can be delivered by any `log.view` login, which becomes its driver; B) any driver, the order moving to them ("taken over"); C) as today, anyone with `log.view`.
- Chosen: A. Leon decided it (driver zones, PR #85, 2026-10-20): only the Owner changes a delivery's driver, and drivers "can't take or pass on a delivery" (`docs/APP-GUIDE.md:332`, `:568`). `log.assign` is the Owner's only (`backend/src/permissions.ts`). The no-driver case keeps today's behaviour (`orders.ts`: `o.driver_user_id || req.auth.userId`), which the driver portal already shows ("Drivers see their own stops plus ones dispatch hasn't assigned yet", `employee-shell.tsx:51`).
- Undo: remove the check; nothing stored changes.
- Confidence: high
- Review: pending

## D3 ⚠ The cap on cash typed at the door is not built in this run (roadmap D2)

- Options: A) refuse cash above what is due unless the app sends `allowCredit: true`; B) a fixed ceiling (due + €500); C) no cap now; D2 closes the abuse paths, and the cap waits for its own change.
- Chosen: C, by rule 2 (easy to undo, no data loss). Security.md's three attacks (fake delivery, fake returns, invented cash) all need a login that isn't the assigned driver, which D2 now refuses. What's left is the assigned driver's own typo, which the phone already flags before confirming ("{amount} more than due — goes to the shop's credit") and Finance's evening count catches. A or B would also refuse deliveries already waiting in phones' offline outboxes from the current app, which never send the flag: those would land in "couldn't be sent" after the upgrade. This goes against the roadmap's pending suggestion, hence ⚠.
- Undo: build A later with a grace period for older queued deliveries (accept them without the flag when `deliveredAt` is before the release).
- Confidence: medium
- Review: pending

## D4. How the refusal looks (R5-BR4)

- Options: A) `403 NOT_YOUR_DELIVERY`; B) `404`, as if the order didn't exist; C) `409 NOT_YOUR_DELIVERY`.
- Chosen: A, by rule 1: the driver can read the order (`ord.view`), so 404 would be untrue, and a 403 with its own code already exists (`SIGNUP_CLOSED`, `routes/auth.ts:130`). The phone's outbox doesn't retry a 403 (`outbox.ts → retryLater`), so the delivery goes to "couldn't be sent" with the reason. Another workspace's order still answers 404 (`loadOrder`), before this check.
- Undo: change the status; the code stays.
- Confidence: high
- Review: pending

## D5. When the Owner delivers another driver's order

- Options: A) as today: the order and delivery record keep the assigned driver, and cash collected is recorded by the Owner; B) the order moves to the Owner first.
- Chosen: A, by rule 3 (smaller): the Owner is the one person who may reassign, so marking a stop delivered from Dispatch isn't the dispute SEC6 describes. Nothing changes for the Owner.
- Undo: reassign in the route when the caller isn't the driver.
- Confidence: medium
- Review: pending

## D6. A refused delivery on the driver's phone, online

- Options: A) treat `NOT_YOUR_DELIVERY` like `WRONG_STAGE`: a delivery holding cash, returns or empties goes to "couldn't be sent" with the reason, so the cash reaches Finance; otherwise a short message; B) a red error message only.
- Chosen: A, by rule 1 (the pattern the driver portal already uses for `WRONG_STAGE`, `employee-shell.tsx:94-101`).
- Undo: drop the branch; the generic error shows.
- Confidence: high
- Review: pending

## D7. Who may take an order no driver has yet (security.md SEC16, low)

- Options: A) as D2: any `log.view` login (a driver, Warehouse, the General Manager), who then becomes its driver; B) only drivers and the Owner.
- Chosen: A, by rule 2 (easy to undo) and rule 3 (smaller): such an order exists only when `/pick` ran with no active driver (or from orders made before driver zones), and a small distributor with no driver set up may have a warehouse worker deliver. Whoever delivers it becomes its driver, so the delivery record and the cash count agree; nobody else can deliver it after that.
- Undo: add `memberType === 'owner' || role is driver` to the no-driver branch.
- Confidence: medium
- Review: pending
