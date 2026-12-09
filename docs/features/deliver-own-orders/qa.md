# QA: deliver-own-orders

2026-11-12. Round 1, run stage: the narrow tests plus a read of the change. The browser walk was blocked (see Results).

## Summary

- The change matches R5-AC1–AC4, AC6 and AC7 as decided in D2–D6. No bugs found.
- The narrow tests pass: 7 API tests and 29 app tests.
- The browser walk with two drivers and the Owner was not done: my shell could not start the servers.
- Albanian and 390 px layout are unchecked in a browser. The Albanian texts exist in `src/i18n-sq.ts:2040-2042`.

## Test plan

| AC / decision | Level | File | Cases | Status |
|---|---|---|---|---|
| R5-AC1 another driver refused, nothing written (D2, D4) | API | `backend/test/deliver-own.test.ts` | Ivet delivers Andreu's order: 403 `NOT_YOUR_DELIVERY`; stage, deliveries, payments and events unchanged | covered |
| R5-AC1 wrong role | API | same | Warehouse login: 403 | covered |
| R5-AC2 own driver delivers; cash recorded by them | API | same | Andreu: 200, payment `recorded_by` = Andreu | covered |
| R5-AC3 Owner may mark any delivery done (D5) | API | same | Owner: 200, stage `delivered` | covered |
| Order with no driver (D2) | API | same | Ivet delivers; she becomes its driver | covered |
| Retry of an already-delivered stop | API | same | Own driver twice: 200 both; another driver: `WRONG_STAGE` | covered |
| Other workspace | API | same | Another tenant: 404, not 403 | covered |
| R5-AC4, AC6 phone keeps cash on refusal (D6) | screen | `src/prototype/screens/staff-flows.test.tsx` | Refusal with cash: kept in "couldn't be sent", toast "…hand it to Finance"; refusal with nothing held: short toast, nothing kept | covered |
| R5-AC7 reason text | logic | `src/prototype/outbox.test.ts` | `whyUnsent` for `NOT_YOUR_DELIVERY` | covered |
| Missing: a Finance or Manager login (no `log.assign`) refused | API | `deliver-own.test.ts` | Only Warehouse is tested; the rule is by permission, so low risk | optional |
| Missing: driver B delivers after the Owner reassigns from A | API | `deliver-own.test.ts` | Assign A, then Owner moves to B: A gets 403, B gets 200 (the walk you asked for, in one test) | recommended |
| Albanian and 390 px | browser | manual | the three new texts at 390 px; long text wraps in the "couldn't be sent" list | not done |

## Results (round 1)

Commands run (run from the repo root with `--root`, because my shell stays in the task folder):

- `npx vitest run --root /home/aleandro/Desktop/magazin/backend test/deliver-own.test.ts`: 1 file, 7 tests, passed.
- `npx vitest run --root /home/aleandro/Desktop/magazin src/prototype/outbox.test.ts src/prototype/screens/staff-flows.test.tsx`: 2 files, 29 tests, passed.
- The full gate was run by the orchestrator (all green), not repeated.

Code read (`git diff`):

- `backend/src/routes/orders.ts` (deliver): the check sits after `assertStage(o, 'delivery')` and after the already-delivered retry branch. It refuses when `driver_user_id` is set, differs from the caller, and the caller lacks `log.assign`. Another workspace's order still answers 404 from `loadOrder`, before this check. Nothing is written before the throw.
- `src/prototype/outbox.ts`: `whyUnsent` has the new reason.
- `src/prototype/screens/employee-shell.tsx`: `NOT_YOUR_DELIVERY` shares the `WRONG_STAGE` branch, so cash, returns or empties are kept and `reload()` runs.
- Albanian: all three texts are present.

Browser check: NOT DONE. What blocked it: the qa-engineer shell hook allows only `npm run dev` and `npm --prefix backend run dev` as written. My shell's working directory is the task folder and cannot be changed, so `npm --prefix backend run dev` looked for `backend` in the wrong place, and the same command with an absolute path was refused. No server could start (ports 5173 and 3001 were free), so no browser, no screenshots and no console or network reading. I relied on the tests.

## Bugs

None found.

## Decisions needed

None.

## Handoff

- Suggest adding the "recommended" API test above: the Owner reassigns A to B; A gets 403 and B delivers.
- The browser walk is still open: Owner moves a stop from driver A to B in Dispatch; A (stop open, cash typed) presses Confirm delivery and should see "ORD-… is now another driver's delivery. The €… you collected wasn't recorded: hand it to Finance." with the stop in "couldn't be sent"; B delivers it; Owner marks one done; then repeat in Albanian at 390 px. Run it from a shell that can start the servers.
