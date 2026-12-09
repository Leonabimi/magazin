# Only the assigned driver delivers an order

Task: "start roadmap implementation am merging prs"
Branch: `autonomous` · Base: `dc1f118` · Started: 2026-11-12
Route: bug fix, with security review (it touches access and money): build with the failing test first → code-reviewer ∥ qa-engineer (run) ∥ security-engineer (code) → fix loop → wrap-up.

Which roadmap item, and why only this one (D1): roadmap item **R5** in [`../client-readiness-roadmap/requirements.md`](../client-readiness-roadmap/requirements.md), finding SEC6 in [`../client-readiness-roadmap/security.md`](../client-readiness-roadmap/security.md). Phase 0's other items (R1–R4) are the merges Leon is doing now. R11 and R12 change the same lines as `fix/phase-b` (#88) and `feat/remove-tiers` (#94), which this branch doesn't have yet, so they wait for the next run, after `npm run team` brings the merged `main` in.

Skipped, and why: qa-engineer (reproduce): SEC6 was confirmed at `backend/src/routes/orders.ts:500` by the previous run's security review and re-read here; the first failing test reproduces it. product-researcher, commercial-strategist, research-verifier, product-manager: the rules come from `requirements.md` R5 and Leon's driver-zones decision. ui-ux-designer: no new screen; two refusal messages reuse the existing toast and "couldn't be sent" list. database-architect, backend-architect: no table changes; one check in one route. performance-engineer: one comparison per delivery. devops-engineer: no CI, env or build change.

## Steps

| # | Step | Agent | Reads | Writes | Status |
|---|---|---|---|---|---|
| 1 | Reproduce | qa-engineer | — | — | skipped (see above) |
| 2 | Decisions | orchestrator | requirements.md R5, security.md SEC6 | decisions.md | done |
| 3 | Build, failing test first | orchestrator | decisions.md | code + tests | done |
| 4 | CI gate | orchestrator | — | this README | done |
| 5 | Code review, round 1 | code-reviewer | the change | review.md | running |
| 6 | Run, round 1 | qa-engineer | the change | qa.md | done (tests pass; browser walk blocked, see Review) |
| 7 | Security review, round 1 | security-engineer | the change | security.md | done |
| 8 | Fix loop (at most 2 rounds) | orchestrator | review.md, qa.md, security.md | code + tests | pending |
| 9 | Wrap-up: commit plan | orchestrator | — | commits.md | pending |

## Build order

1. API test (`backend/test/deliver-own.test.ts`): another driver and a Warehouse login are refused with `403 NOT_YOUR_DELIVERY` and nothing is written; the assigned driver and the Owner succeed; an order with no driver can be delivered and its deliverer becomes its driver; another workspace's order answers 404. Fails on the base.
2. The check in `POST /orders/:id/deliver`; existing tests that delivered as the wrong driver are moved to the assigned one.
3. App: the refusal reason in the phone's "couldn't be sent" list (`outbox.ts → whyUnsent`), and the driver portal keeps a refused delivery that held cash, returns or empties (as it does for `WRONG_STAGE`). Tests beside each.
4. Albanian for the new texts; `docs/APP-GUIDE.md` (Driver) and `ARCHITECTURE.md` (the invariant), `backend/README.md` if it lists error codes.

## CI gate (step 4)

All pass on the change: eslint, i18n-check (1,662 texts, 0 without Albanian), docs-check, typecheck (app and API), app 401 tests in 60 files, API 293 tests in 37 files, coverage above both thresholds (app lines 74.3%, API lines 95.4%), build.

`npm run lint:all` itself stopped at its first step: ESLint can't read `.pnpmfile.cjs`, one of the sandbox's placeholder files at the repo root (the sandbox denies reading it). The same three steps were run by hand: `npx eslint . --ignore-pattern '.pnpmfile.*'`, `node scripts/i18n-check.mjs`, `node scripts/docs-check.mjs`. Outside the sandbox the file doesn't exist, so `npm run lint:all` is unaffected; the commit skill re-runs it.

## Review

- Decisions to look at: (⚠ first; details in decisions.md)
- Keys to add:
- Blocked, needs Leon:
- Left open:
- Browser check:
- Albanian text to review:
