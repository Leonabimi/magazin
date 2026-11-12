# Client readiness, market, profit and roadmap

Task: "check magazine app explore code the app explore the market is this ready for clients and what profits can i get from this app than make a roadmap what needs to be imlemented"
Branch: `autonomous` · Base: `8c48d17` · Started: 2026-11-12
Route: an idea not decided yet + pricing (product-researcher ∥ commercial-strategist → research-verifier → product-manager → decision point A, then stop, no build), with two audit agents added for "is this ready": security-engineer (access and data, on today's `main`) and devops-engineer (production setup). The orchestrator runs the CI gate itself for code health.

Skipped, and why: ui-ux-designer, database-architect, backend-architect (nothing is built in this route; the roadmap items each get their own `/team` run later); performance-engineer (the one speed problem known, the sign-in flood, is an access-and-load issue security-engineer re-checks; no new pages); qa-engineer and code-reviewer (no change to test or review; the orchestrator runs the full test gate, and the browser golden path last passed on 2026-10-23 with no app code changed since).

## Steps

| # | Step | Agent | Reads | Writes | Status |
|---|---|---|---|---|---|
| 1 | Market and competitors | product-researcher | the spec, this README | research.md | done |
| 2 | Pricing, revenue and profit | commercial-strategist | the spec, this README, research.md if done | commercial.md | done |
| 3 | Security readiness audit of `main` | security-engineer | the code, this README | security.md | done |
| 4 | Production readiness audit | devops-engineer | deploy/, Dockerfile, CI, docs/DEPLOY.md, this README | devops.md | done |
| 5 | Code health: the CI gate | orchestrator | the code | this README (Code health) | done |
| 6 | Check the research claim by claim | research-verifier | research.md, commercial.md, devops.md | verification.md | done |
| 7 | Readiness verdict and roadmap as requirements | product-manager | everything above | requirements.md | done |
| 8 | Decision point A | orchestrator | requirements.md and the other files | decisions.md | done |
| 9 | Wrap-up: commit plan | orchestrator | — | commits.md | done |

## What earlier sessions found (context, verify against the code)

From Leon's earlier sessions with Claude (not in the repo). Agents: treat these as leads to re-check, not facts.

- **Readiness audits.** 2026-10-20: about 70% ready for paying clients. 2026-10-23 re-audit on `main` 8f8fa03: about 75%. A leak probe (15 logins, 2 workspaces, 1,540 requests) found 0 cross-tenant or cross-shop leaks; all 78 cross-tenant writes were refused. A browser golden path (shop → manager → finance → warehouse → driver on a phone → finance count → shop) passed 7/7.
- **App code since then.** `git diff 8f8fa03 8c48d17` touches only CI workflows, `.gitignore`, `package.json`, `CLAUDE.md` and docs: the product code on `main` is the code that was re-audited.
- **Findings of 2026-10-23 (on `main` still, unless a PR below fixes them):**
  - Ops: the server is a laptop behind a quick tunnel; backups only on the same disk; every current build has `VITE_DEMO=1` (offline fallback to fake data); SMTP and `OPERATOR_*` unset; the ghcr.io image was never published (Actions billing); no Android release key on this laptop.
  - Code, medium: a sign-in flood freezes the API (argon2Sync ~74 ms; 8 connections took /health from 4 to 413 ms; the lockout is per IP+email); unauthenticated `POST /errors` can burn the SMTP quota (~180 alert mails an hour per IP); the Owner's delete-account wipes the workspace at once; `migrate()` runs before the startup backup; the offline outbox `write()` swallows storage-quota errors yet shows "saved on this phone".
  - Small: `/products/import` refuses more than ~3,700 rows (Fastify 1 MiB body limit); 30-day JWT with no server-side logout; `listOrders` skips the shop filter if a `client_user` had no `business_id`; the cart opener is a div; `e2e/seed-data.spec.js` broken since #79 and #85.
  - Gaps: no shop import, no full data export, one cash count per driver per day; any driver can deliver another driver's order through the API (cash booked to the assigned driver).
- **Fixes built but not merged into `main`** (branches exist locally and on origin):
  - `fix/phase-b` (PR #88): survive sign-in floods, cap alert emails, 30-day workspace deletion, full data export, copy before upgrades, sign out everywhere, demo off by default, seed-data spec fixed, golden-path browser test.
  - `feat/plan-limits` (PR #90): a full plan refuses the next staff login (409 `STAFF_LIMIT`), limit set per workspace on Platform → Clients.
  - `feat/remove-tiers` (PR #94): shop tiers and credit limits removed (Leon's request, 2026-10-30).
  - `test/e2e-full-flow` (PR #95): 122-test full-flow browser suite and ~35 fixes it found; its specs 04–05 clash with #94.
- **Leon's decisions that bind this run:**
  - Plans (2026-10-23): Start €49/month up to 10 staff logins; Biznes €99 up to 30; Pro €199 above 30 plus same-day support and on-site training. Every feature on every plan; shop logins free and unlimited; setup €0–150, free with a year paid ahead (10 months for 12). Staff logins = Manager, Finance, Warehouse, Driver members active or invited. Leon finds the market price-sensitive (local tools €10–49/month; Klikont Pro €49 for 10 users).
  - Billing (2026-10-20): monthly invoice with bank details, the operator marks it paid, reminder 7 days before due, read-only after 14 days unpaid, data never deleted. Stripe is not available in Kosovo.
  - Shop tiers and credit limits: removed; don't propose them again (2026-10-30).
  - Drivers and warehouse never see shop finance data or cost prices (2026-10-12).
  - Cost, margin and revenue reports exclude VAT; amounts owed and paid include VAT.
  - Every feature is designed and shown to Leon before it is built (2026-10-10).
- **Approved feature list (2026-10-10)**, status: 1 returns and damaged goods (done) · 2 prices per shop (done) · 3 driver end-of-day cash and shop statement (done) · 4 van sales (done, behind a flag) · 5 sales reps (visits, GPS check-in, targets) · 6 lot/expiry FEFO · 7 supplier purchase orders and reorder suggestions · 8 credit hold (dropped) · 9 online payment (Raiffeisen Pay-By-Link first) · 10 AI order reading phase 2 (email, voice notes) · 11 multi-warehouse · 12 "you usually order" suggestions · 13 accountant export · 14 loyalty points. Also proposed, waiting: a product's place in the warehouse.
- **Market notes (2026-10-23)**: Kosovo ARBK active-business counts that fit now: drinks wholesale 325, mixed food and drink 391, coffee 239, water/soft-drink producers 134; dairy, bakeries and fresh food need features first (a sales-agent role, weights such as 2.5 kg, taking back unsold goods from earlier deliveries). Twenty prospects listed (wave 1 found online: Argo Drinks, Liridoni Distribution, Kosmonte Foods, Sirius Wine, Lufi, EMONA). Fiscal: under AI 01/2026, B2B tax invoices need no SEF; only consumer sales need ATK-certified software. Europe later, in steps: GDPR papers, Data Act export, e-invoicing, more languages; diaspora-run wholesalers in DE/AT/IT first; competitors there Choco, Orderlion, Rekki.

## Code health (step 5)

The whole CI gate on `8c48d17` (= `main`), run 2026-11-12. Every check passes:

| Check | Result |
|---|---|
| `npm run lint:all` | eslint clean; i18n-check: 1,660 texts, 0 without Albanian; docs-check OK (147 source files, 42 Markdown files) |
| `npm run typecheck:all` | app (normal + strict list) and API clean |
| `npm run test:all` | app 399 tests in 60 files pass; API 286 tests in 36 files pass |
| Coverage (statements / branches / functions / lines) | app 69.7 / 63.6 / 60.6 / 74.3 %; API 91.1 / 82.3 / 93.3 / 95.4 %; both above their thresholds |
| `npm run build` | passes |
| `npm audit --omit=dev --audit-level=high` | app: 0 vulnerabilities. API: 0 high; 5 moderate, all nodemailer's address parser (GHSA-8c8m-p3m8-cjg8, GHSA-m943-m63m-w62w, GHSA-85x2-q946-cp5h); the fix is nodemailer 10.5.0, outside the current range. Magazin only mails addresses it stored itself, so this is low risk, but it belongs in the first month |

Not run here: the browser checks (`e2e/`), because no app code changed since the 2026-10-23 golden path and responsive audit passed. The full-flow suite on `test/e2e-full-flow` (PR #95) raises app coverage to about 100% of lines but is not merged.

## Build order

None: this route stops at decision point A. Each roadmap item becomes its own `/team` run (or a merge Leon does) after Leon's review.

## Review

The answer to the task is in [`requirements.md`](requirements.md): "Readiness verdict", "Profit outlook" and "Roadmap" (R1–R40). The sources behind it are `research.md`, `commercial.md`, `security.md`, `devops.md`, with `verification.md`'s corrections applied.

- Decisions to look at: (⚠ first; details in decisions.md)
  - ⚠ D4: 1–2 free 60-day pilots before charging.
  - ⚠ D8: prices written "€49 + VAT" (no change until Leon registers for VAT).
  - ⚠ D9: company form, blocked (below).
  - D1 and D2: only the assigned driver (or the Owner) delivers; cash above what is due needs the driver's confirmation. These shape the first code item after the merges (R5).
  - D3: merge order #88 (with the SEC9 fix) → #90 → #94 → #95.
  - D5–D7, D10–D14: positioning, which gaps first, field check, spending, server, backups, accountant files.
- Keys to add: none in the repo. For production (R6–R8, R16): `JWT_SECRET`, `SMTP_URL`, `MAIL_FROM`, `PUBLIC_URL`, `OPERATOR_EMAILS`, `ALERT_EMAIL`, `OPERATOR_NAME/_ADDRESS/_EMAIL/_NUI/_IBAN/_BANK/_VAT_RATE`, and the off-site backup bucket's key (D13), all only in the server's `.env`.
- Blocked, needs Leon:
  - D9: the company form (registering a company is outside the repo); take it to an accountant.
  - Merging #88, #90, #94, #95: runs never merge. A coding session should prepare #88 with the SEC9 fix first.
  - All "Leon" items in Phase 1: R6–R10 (server, email, backups, restore drill, builds), R14–R19 (company and bank, lawyer, operator details, support promise, field check, pilot letter).
- Left open:
  - Couldn't be confirmed (verification.md): official ARBK counts (only a third-party mirror, 1,094 active of which about 721 are distributors), Brevo's free sending limit, Google Play's testing rule for new personal accounts, and the costs of a lawyer, an accountant, company registration and Windows signing.
  - Klikont lists "Porosi online B2B": Leon should try it before a sales pitch says Magazin's shop portal is unique (R18).
  - The API has 5 moderate `nodemailer` advisories; the fix is a major version (R22).
  - The security review read `fix/phase-b` as code; there was no live probe (no API running), and devops couldn't diff that branch. Both rely on the 2026-10-23 probe for isolation.
- Browser check: not run; no app code changed since the 2026-10-23 golden path and responsive audit.
- Albanian text to review: none (no visible text added).
