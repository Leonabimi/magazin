# Requirements: client-readiness-roadmap

2026-11-12 · Read: this folder's `verification.md`, `research.md`, `commercial.md`, `security.md`, `devops.md`, `README.md`; `docs/APP-GUIDE.md` (Businesses, Team, Products, Orders, Vans, Dispatch, Invoices, VAT books, Settings, Terms, Subscription, Platform, Driver, Client portal); `docs/FISCAL.md` §1–2a; `.claude/skills/magazin-domain/SKILL.md`; `backend/src/permissions.ts`, `schema.sql` (quantities, `cash_handovers`, `plan_price`), `routes/products.ts` (import), `routes/businesses.ts` (guards), `app.ts` (`/health`). No `decisions.md` with `Review: approved` exists yet in any task folder.

## Summary

- **Magazin is not ready for clients today, but it is close.** The code is good and tested. What is missing is mostly outside the code: a real server, backups on another machine, a company, a lawyer-read contract and a support promise.
- **Pilot:** one friendly free pilot is possible after Phase 0 (merge the four built branches, fix SEC6) and the server steps. That is about 1–2 weeks of work.
- **Paying clients:** possible after all of Phase 1. That is about 3–6 weeks, and most of the time is waiting for the company registration and the lawyer.
- **Money:** in the base case, Magazin is a side income: about €1.2k profit in year 1, €8.9k in year 2 and €18k in year 3. It becomes more than a side income at about 25–30 paying clients.
- The roadmap has 40 items (R1–R40) in four phases. Each code item has rules and acceptance criteria, so it can be its own `/team` run. The order of Phases 2 and 3 should follow what 5–10 distributors say in the field check (R18).

## Readiness verdict

| | Ready today? | Ready after | Rough readiness |
|---|---|---|---|
| (a) One friendly free pilot | **No** | Phase 0 (R1–R5) + R6, R8, R9, R10, R19 | **about 80%** |
| (b) Paying clients | **No** | All of Phase 0 and Phase 1 (R1–R19) | **about 65%** |

**Blockers for (a), the free pilot:**
1. R1: merge `fix/phase-b` with the SEC9 fix. Without it, one person can freeze the server for everyone (SEC1, high).
2. R5: fix SEC6. Today any driver can deliver another driver's order and type any cash amount.
3. R6: a real server. A laptop behind a quick tunnel is not acceptable for a company's real orders.
4. R8 + R9: backups on another machine, and a restore that has been tried once.
5. R10: app builds with the demo off, pointing at the real server.
6. R19: a one-page pilot letter with an end date.

**Extra blockers for (b), paying clients:**
1. R2: plan limits merged, or the plans can't be enforced.
2. R14: a registered company with a bank account (IBAN). Without it Leon can't invoice.
3. R15: terms, privacy text and a data-processing agreement read by a lawyer.
4. R7 + R16: email working and the operator details (`OPERATOR_*`) set, because invoices, reminders and resets go by email.
5. R17: a written support promise (phone/WhatsApp, hours, first answer time).
6. R11: health and backup checks in the code, and a correct DEPLOY.md.
7. R12: shop import, so a new client does not type 200 shops by hand (see Decision D6).

**One line per area:**
- **Code: about 85%.** The whole CI gate passes on `main` (399 app and 286 API tests, coverage above the limits, build OK). But four finished branches (PR #88, #90, #94, #95) are not merged.
- **Security: about 70% on `main`, about 95% after R1 and R5.** Tenant and shop isolation hold: the 2026-10-23 probe found 0 leaks, and no product code changed since. On `main` there is 1 high finding (SEC1) and 5 medium ones (SEC2–5, SEC10). `fix/phase-b` fixes them. SEC6 (medium) has no fix yet.
- **Production: about 30%.** The repo has everything needed (Docker image, Caddy, daily backups, alerts, billing). But nothing runs for real: the server is a laptop, backups sit on the same disk, the image was never published, and email is not set up.
- **Legal and commercial: about 25%.** The billing code works. But there is no company, no bank account, no lawyer-read terms or data-processing agreement, and no support promise.
- **Market fit: about 60%.** Magazin fits drinks and mixed food-and-drink distributors (about 721 active firms in Kosovo). Two gaps are likely to come up in a sale: shop import and an export for the accountant. Klikont costs the same €49 and lists "Porosi online B2B", so the "shop portal" advantage is not yet proven. Nobody has interviewed a distributor yet.

Why 65% and not the 75% of 2026-10-23: that audit counted mostly code and server. This one also counts the legal, commercial and market work.

## Profit outlook

These are the numbers after the verifier's corrections (verification.md rows 50–55 and corrections 7 and 11). Prices are Leon's (€49 / €99 / €199). "Average price" is after the prepay discount (10 months for 12). "Fixed costs" are the server, email, domain, accountant, lawyer and store accounts. Profit is before Leon pays himself, after costs and Kosovo tax. All figures are rounded.

**The server cost changed.** The cheap Hetzner CX23 (about €7 a month with backups) can't be ordered since about June 2026. The next 4 GB plan costs about €20–24 a month with backups. All running costs together are then about €25–40 a month. That lowers each year's profit by about €0.2k. The break-even point barely moves.

**Base case** (the one to plan with)

| | Year 1 | Year 2 | Year 3 |
|---|---|---|---|
| Paying clients at year end | 8 | 20 | 35 |
| Average price per client per month | €65.5 | €65.5 | €65.5 |
| Revenue | €3.6k | €11.7k | €22.5k |
| Fixed costs | €2.0k | €1.6k | €1.9k |
| Profit before Leon's pay | €1.2k | €8.9k | €18.3k |

36 months: revenue about €38k, profit about €28k. At month 36, about €2,300 comes in each month. Cash break-even: month 5–6, at about 3 clients. Leon's time (valued at €10 an hour) is paid back at about month 30.

**Conservative case**

| | Year 1 | Year 2 | Year 3 |
|---|---|---|---|
| Paying clients at year end | 3 | 8 | 12 |
| Average price per client per month | €58 | €58 | €58 |
| Revenue | €1.2k | €4.0k | €7.2k |
| Profit before Leon's pay | about −€1.0k | €2.1k | €4.6k |

36 months: revenue about €12.4k, profit about €5.7k. Running costs are covered at about 3 clients; year 2 is the first year with a profit. Leon's time is not paid back within 36 months (about €2.5 an hour).

**Optimistic case** (needs referrals from accountants or a reseller, and a part-time helper from year 2)

| | Year 1 | Year 2 | Year 3 |
|---|---|---|---|
| Paying clients at year end | 15 | 40 | 75 |
| Average price per client per month | €75 | €75 | €75 |
| Revenue | €7.7k | €26.1k | €53.4k |
| Profit before Leon's pay | €5.0k | €21.7k | **€36–37k** (not €40k) |

36 months: revenue about €87k, profit about **€63–64k** (not €67k). In year 3 the turnover passes €30k, so from about month 7 Leon must charge VAT and pay 10% corporate tax. Leon's time is paid back at about month 14.

**In plain words:** this is a side income, not a salary, until about **25–30 paying clients**. In the base case that is around month 30. Under €30k a year turnover, Leon pays 9% tax on gross receipts (services) and no VAT; an accountant must confirm that a software subscription counts as "services".

## Problem and goal

Leon wants to sell Magazin to Kosovo distributors, but he does not know how ready it is or what to build next. The goal is a plain verdict and an ordered list of work, where every code item is small and clear enough to become one `/team` run.

This task touches every part of Magazin, but changes none of it: it only plans. The items touch the sign-in and security code, delivery and driver cash, backups and health checks, shop data import, billing, the server setup and documents, and Leon's legal and commercial work.

## Users and apps

| Who | Where | What this roadmap changes for them |
|---|---|---|
| Leon (operator, seller) | Platform screens, the server, his company | Server, email, billing details, contracts, support, sales |
| Owner of a distributor | Staff app (web, phone, desktop) | Safer account deletion, data export, shop import, accountant export |
| General Manager, Finance, Warehouse | Staff app | Plan limits on logins, more than one cash count a day, later features |
| Driver | Phone app (often offline) | Can deliver only their own orders; told clearly when phone storage is full |
| Shop | Client portal | No change in Phases 0–1; later: suggestions, loyalty, online payment |
| The distributor's accountant | Files from Finance | Accountant export (R20) |

## User stories

- As **Leon**, I want a clear yes/no and a list of blockers, so that I know when I can sign the first client.
- As **Leon**, I want each item small and ordered, so that I can approve and run them one at a time.
- As **an Owner**, I want my data backed up on another machine and exportable, so that I can trust a new vendor with my whole order book.
- As **an Owner**, I want to load all my shops from a spreadsheet, so that day one is not spent typing.
- As **Finance**, I want each driver's cash to match the orders that driver really delivered, so that a shortfall is blamed on the right person.
- As **a driver**, I want the app to tell me when it could not save a delivery, so that I write it down and no cash goes missing.
- As **an accountant**, I want one monthly file with invoices, credit notes and payments, so that I can book them in my own software.

## Business rules

These rules hold for the whole roadmap. Each item's own rules are under its entry in [Roadmap](#roadmap).

- **BR1 (Leon, README "Leon's decisions", 2026-10-23):** plans are Start €49 a month (up to 10 staff logins), Biznes €99 (up to 30), Pro €199 (above 30, with same-day support and on-site training). Every feature is on every plan. Shop logins are free and unlimited. Setup costs €0–150 and is free with a year paid ahead (10 months for 12). Staff logins = Manager, Finance, Warehouse and Driver members that are active or invited. No item changes these prices.
- **BR2 (Leon, README, 2026-10-20):** billing is a monthly invoice with bank details. Leon marks it paid. A reminder goes 7 days before the due date. The workspace becomes read-only after 14 days unpaid. Data is never deleted for a late payment. Stripe is not used (not available in Kosovo).
- **BR3 (Leon, README, 2026-10-30):** no shop tiers, no credit limits, no credit hold. No item brings them back.
- **BR4 (Leon, README, 2026-10-12; Spec: magazin-domain "Money is for fin.view"):** drivers and warehouse never see a shop's money or a product's cost price, in any new screen or API answer.
- **BR5 (Leon, README):** cost, margin and revenue reports exclude VAT; amounts owed and paid include VAT.
- **BR6 (Leon, README, 2026-10-10):** every new feature is designed and shown to Leon before it is built. Merges and bug fixes (Phase 0) follow the review of the PR instead.
- **BR7 (Spec: FISCAL.md §1):** a distributor that sells to businesses issues tax invoices; it needs no ATK-certified software. Only sales to final consumers need it. No item depends on ATK certification.
- **BR8 (Spec: CLAUDE.md Rules, FISCAL.md §2):** issued invoices are never edited or deleted. Every correction is a credit note through `fiscal-docs.ts`.
- **BR9 (Spec: CLAUDE.md "Keys"):** an outside service's key is empty in `backend/.env.example`, and the code runs without it in development.
- **BR10 (Proposed):** an item marked "Leon" is work outside the code (company, lawyer, server account, sales). A `/team` run can prepare a checklist or a document draft for it, but cannot do it.

## Acceptance criteria

These criteria hold for **every code item** in the roadmap (CAC = common acceptance criterion). Each item adds its own.

- **CAC1 · other tenant.** Given a login of workspace A, when it asks for or changes any record of workspace B by id, then the API answers 404 and nothing changes. Given a shop login, when it asks for another shop's record, then the API answers 404.
- **CAC2 · wrong role.** Given a login without the right permission, when it calls the new or changed endpoint, then it gets 403 (or the item's own code), and the screen does not show the action.
- **CAC3 · money stays hidden.** Given a Driver or Warehouse login, when it reads any new or changed endpoint, then no `cost_price`, `balance`, `credit`, `credit_limit`, `payment_terms_days` or `notes` of a shop is in the answer (`staff-scope.test.ts` covers the endpoint).
- **CAC4 · two languages.** Given the app in Albanian, when any new screen, message or email appears, then every text is in Albanian; in English, every text is in English. `node scripts/i18n-check.mjs` prints 0 missing.
- **CAC5 · phone width.** Given a phone 390 px wide, when the new screen opens, then nothing scrolls sideways, every button is at least 40 px tall, and `e2e/responsive-audit.mjs` reports 0 problems.
- **CAC6 · formats.** Money shows through `eur()`, dates through `fmtDate`/`dayLabel`, search through `matches()`, and price inputs accept "16,80".
- **CAC7 · done means done.** Lint, typecheck, both test suites with coverage, `i18n-check`, `docs-check` and the build pass. `docs/APP-GUIDE.md` (behaviour) and `ARCHITECTURE.md` (tables, invariants) are updated in the same change. Coverage limits are never lowered.

## Roadmap

How to read an item: **Why** = the finding and where it comes from. **Size**: S = up to 1 day, M = 2–5 days, L = more than a week. **Owner**: "code" = a `/team` run or a coding session; "Leon" = Leon's own work outside the code. **Needs** = items that must come first.

### Phase 0 · Merge and fix what is built

Four branches are finished, tested and pushed, but not merged into `main`. Claude sessions can't merge PRs (blocked before), so Leon merges. A coding session resolves conflicts and applies the SEC9 fix. **Merge order** (Decision D3): R1 → R2 → R3 → R4, then R5. After each merge, the full CI gate must pass on `main` before the next one.

#### R1 · Merge `fix/phase-b` (PR #88), with the SEC9 fix

- **Why:** security.md SEC1 (high), SEC2, SEC3, SEC4, SEC5, SEC10 (medium), SEC7, SEC8, SEC11 (low), all still on `main`. Also: demo mode off by default and the broken `e2e/seed-data.spec.js` (README). SEC9: the branch's 30-day deletion can fail every hour and never delete.
- **Size:** M · **Owner:** code (apply SEC9, resolve conflicts) + Leon (review and merge) · **Needs:** nothing.
- **Rules:**
  - R1-BR1 (Proposed, security.md SEC1; built): the sign-in password check runs off the main thread, at most 2 at a time. After 30 failed sign-ins from one IP in 15 minutes, that IP is refused before any password check.
  - R1-BR2 (Proposed, SEC2; built): error reports from signed-out apps are stored but never emailed. At most 100 new anonymous kinds are kept per hour. At most 10 alert emails go out per hour in total (`ALERT_MAX_PER_HOUR`).
  - R1-BR3 (Proposed, SEC3; built): at most 3 password-reset emails per address per 15 minutes, from any IP.
  - R1-BR4 (Proposed, SEC4; built): the Owner's "delete account" schedules the deletion 30 days ahead. The Owner can cancel it, the app shows a banner, and the Owner can download a full export first.
  - R1-BR5 (Proposed, SEC9): when the deletion runs, it completes even if a login of that workspace is still named by a row outside it (for example `error_reports.user_id`). That login is anonymised instead. The Owner's other memberships are disabled before anonymising (the change from `test/e2e-full-flow`).
  - R1-BR6 (Proposed, SEC5; built): before the server changes the database structure, it saves a copy (`pre-upgrade-<time>.db`). Only when there is something to change.
  - R1-BR7 (Proposed, SEC7; built): "Sign out" ends that session on the server. "Sign out everywhere" ends all of them.
  - R1-BR8 (Proposed, SEC8; built): a shop login with no shop is refused (401) on every route.
  - R1-BR9 (Proposed, SEC10; built): when the phone can't store a delivery, the app first drops cached data to make room. If that fails, the driver sees "not saved, write it down", never "saved on this phone".
  - R1-BR10 (Proposed, SEC11; built): the product import accepts up to 8 MiB (about 5,000 rows). The 5,000-row cap stays.
  - R1-BR11 (Proposed, README; built): app builds have the demo fallback off unless it is turned on.
- **Acceptance:**
  - R1-AC1: Given one IP, when it sends 60 sign-ins with random emails in a minute, then the 31st and later are refused without a password check, and `/health` keeps answering in normal time.
  - R1-AC2: Given a signed-out app, when it posts 500 different errors, then no alert email is sent for them, and at most 100 new kinds are stored that hour.
  - R1-AC3: Given an Owner's email, when "Forgot password?" is asked 10 times in 15 minutes from different IPs, then at most 3 emails are sent.
  - R1-AC4: Given an Owner who deletes the account, when they confirm, then nothing is deleted yet, a banner shows the date 30 days ahead, and "Cancel deletion" keeps everything.
  - R1-AC5 (SEC9): Given a workspace due for deletion whose staff login has an `error_reports` row, when the hourly deletion runs, then the workspace is gone, the login is anonymised, and the run does not roll back. A test in `backend/test/` proves it.
  - R1-AC6: Given a server with a pending structure change, when it starts, then a `pre-upgrade-…db` copy exists before the change runs.
  - R1-AC7: Given a token from a session that signed out, when it is used again, then the API answers 401.
  - R1-AC8: Given a phone with full storage, when the driver confirms a delivery offline, then the app does not say "saved" and tells the driver to write it down.
  - R1-AC9: After the merge, the full CI gate and the browser golden path (shop → manager → finance → warehouse → driver → finance count → shop) pass on `main`.

#### R2 · Merge `feat/plan-limits` (PR #90)

- **Why:** commercial.md blocker 8: without it, the plans can't be enforced (BR1).
- **Size:** S · **Owner:** Leon (review and merge), code (conflicts) · **Needs:** R1.
- **Rules:**
  - R2-BR1 (Leon, pricing decision 2026-10-23; built): when a workspace is full, the next staff login (new, invited, or re-enabled) is refused with `409 STAFF_LIMIT`.
  - R2-BR2 (Leon, 2026-10-28; built): the Owner, shop logins and disabled members do not count. A company already over its limit loses no login.
  - R2-BR3 (Leon; built): Leon sets the limit per workspace on Platform → Clients (Start / Biznes / Pro). A workspace with no limit set has no limit.
- **Acceptance:**
  - R2-AC1: Given a Start workspace with 10 staff logins, when the Owner invites an 11th, then it is refused and the Owner reads why, in Albanian or English.
  - R2-AC2: Given that workspace, when the Owner adds a shop login, then it works.
  - R2-AC3: Given a workspace with 12 staff and a new limit of 10, when the limit is saved, then all 12 keep working, and the 13th is refused.

#### R3 · Merge `feat/remove-tiers` (PR #94)

- **Why:** Leon's decision of 2026-10-30 (BR3). APP-GUIDE on `main` still shows tiers and credit limits (Businesses, Client portal).
- **Size:** S · **Owner:** Leon (review and merge), code (conflicts) · **Needs:** R2.
- **Rules:**
  - R3-BR1 (Leon, 2026-10-30; built): every deal is for every shop. No screen or API answer shows or uses a tier or a credit limit. The database columns stay, unused.
- **Acceptance:**
  - R3-AC1: Given any role, when any screen opens, then no tier name (Bronze/Silver/Gold/Platinum) and no credit limit appears.
  - R3-AC2: Given the order detail, when the Owner approves, then no check mentions a credit limit.
  - R3-AC3: `docs/APP-GUIDE.md` no longer describes tiers or credit limits.

#### R4 · Merge `test/e2e-full-flow` (PR #95)

- **Why:** README: a 122-test browser suite and about 35 fixes it found. It brings app line coverage to about 100%. Its specs 04–05 clash with R3.
- **Size:** M · **Owner:** code (rewrite specs 04–05 for "no tiers", resolve conflicts) + Leon (merge) · **Needs:** R3.
- **Rules:**
  - R4-BR1 (Proposed): the SEC9 fix exists once, in the place R1 put it (`workspace-data.ts`). The branch's older copy in `routes/auth.ts` is dropped.
  - R4-BR2 (Proposed): specs 04–05 test today's rules (no tiers, no credit limits), not the old ones.
  - R4-BR3 (Spec: CLAUDE.md Gotchas): the coverage limits are raised to what the suite reaches, never lowered.
- **Acceptance:**
  - R4-AC1: Given `main` after the merge, when the full-flow suite runs, then all its tests pass.
  - R4-AC2: The list of the ~35 fixes is in the PR body, and each fix has a test.
  - R4-AC3: The shop's cart opener is a real button (README "small" finding). If the branch does not fix it, it is fixed here.

#### R5 · Only the right person may deliver an order (SEC6)

- **Why:** security.md SEC6 (medium, no branch fixes it). Today any Driver or Warehouse login can deliver any out-for-delivery order and type any cash. The cash lands in the caller's count, while the delivery record names the assigned driver. Returns can issue credit notes. Typed cash above what is due becomes shop credit.
- **Size:** S · **Owner:** code · **Needs:** R4 (to avoid conflicts in `orders.ts`), or R1 if R4 slips. Decisions D1 and D2.
- **Rules (with the recommended options of D1 and D2):**
  - R5-BR1 (Spec: APP-GUIDE Driver "they can't take or pass on a delivery" and Dispatch "Only the Owner changes a delivery's driver"; Leon, driver zones 2026-10): an order with a driver can be delivered only by that driver, the Owner, or a login holding `log.assign`. Anyone else gets `403 NOT_YOUR_DELIVERY`.
  - R5-BR2 (Proposed, security.md): an order with no driver can be delivered by any login holding `log.view`, as today. That login is then saved as the order's driver, so the record and the cash count agree.
  - R5-BR3 (Proposed, D2): cash above what is due is refused with `422 CASH_ABOVE_DUE`, unless the request says `allowCredit: true`. The driver app sends it only after the warning it already shows ("this becomes the shop's credit").
  - R5-BR4 (Proposed, security.md): the phone's outbox puts a `NOT_YOUR_DELIVERY` refusal under "couldn't be sent" with the reason, and does not retry it.
  - R5-BR5 (Spec: CLAUDE.md Rules, `tx`): a refused delivery writes nothing: no delivery row, payment, return, credit note, shop credit or order event.
- **Acceptance:**
  - R5-AC1: Given an order assigned to driver A, when driver B delivers it, then B gets 403 `NOT_YOUR_DELIVERY`, and the order stays "out for delivery".
  - R5-AC2: Given the same order, when a Warehouse login delivers it, then it gets the same refusal.
  - R5-AC3: Given the same order, when driver A delivers it with cash, then it works, and the cash is in A's count.
  - R5-AC4: Given the same order, when the Owner delivers it, then it works.
  - R5-AC5: Given an order with €40 due, when the driver sends €400 without `allowCredit`, then it is refused with `CASH_ABOVE_DUE`. With `allowCredit: true`, €360 becomes shop credit, as today.
  - R5-AC6: Given driver B's phone offline with a refused delivery in its outbox, when it syncs, then the delivery shows under "couldn't be sent" with the reason in Albanian or English, and is not sent again.
  - R5-AC7: An order of another workspace answers 404, not 403 (CAC1).

### Phase 1 · Before the first paying client

Items marked **Leon** are his own work. The order inside this phase: start R14 (company) and R15 (lawyer) on day one, because they take the longest; do the server items (R6–R10) in the order devops.md gives; build R11–R13 while waiting.

#### R6 · A real server · Leon

- **Why:** devops.md: the server is a laptop behind a quick tunnel. commercial.md blocker 4.
- **Size:** S (about 3 hours) · **Owner:** Leon, with DEPLOY.md · **Needs:** R1 merged (or a manual backup before every update). Decisions D11, D12.
- **What it covers:** a domain and DNS (about €1 a month); a Hetzner server (see D12); SSH key only, a firewall for ports 22/80/443, automatic security updates, Docker; `docker compose build` on the server (D11); `.env` with `JWT_SECRET`, `DOMAIN`, `ACME_EMAIL`, `TRUST_PROXY=1`, `SIGNUP` closed; the padlock and `/health` checked.
- **Must be true:** `TRUST_PROXY=1` is set (security.md: without it, 30 typos lock everyone out together). Sign-up stays closed. The demo workspace, whose password is public, is never loaded on a server that holds a client. `.env` and the JWT secret are kept in a password manager (they are not in the backup).

#### R7 · Email from the server · Leon

- **Why:** devops.md, commercial.md blocker 5: invites, password resets, subscription invoices, reminders and alerts all need email. Unset today.
- **Size:** S (about 1 hour) · **Owner:** Leon · **Needs:** R6.
- **What it covers:** a free SMTP account (Brevo is the proposal; its free daily limit could not be confirmed); SPF and DKIM records for the domain; `SMTP_URL`, `MAIL_FROM`, `ALERT_EMAIL`, `OPERATOR_EMAILS`; a test reset, a test invite and a test error alert.

#### R8 · Backups on another machine, and monitors · Leon

- **Why:** devops.md: backups sit on the same disk; nothing alerts when the server, the disk or the backup stops.
- **Size:** S (about 2 hours) · **Owner:** Leon (a coding session can write the cron script) · **Needs:** R6. Decision D13.
- **What it covers:** a daily host cron that copies the newest backup, encrypted, to a free cloud bucket (Cloudflare R2 or Backblaze B2, 10 GB free each, confirmed), keeping 30 days; a healthchecks.io heartbeat (free, 20 checks) from the same cron, which also checks free disk and the backup's age; UptimeRobot (free, 5-minute keyword check on `"ok":true` at `/api/health`). UptimeRobot's free SSL warning is not confirmed; Caddy renews certificates by itself.

#### R9 · Try a restore once · Leon

- **Why:** devops.md: no restore was ever tested, and DEPLOY.md's restore steps look wrong (a root-owned file, old `-wal`/`-shm` files left behind).
- **Size:** S (about 1.5 hours) · **Owner:** Leon · **Needs:** R8, R11 (the corrected steps).
- **Done when:** the latest off-site copy is restored on the laptop or a second server, `db-check` passes, Leon can sign in and see the latest orders, and the time it took is written in DEPLOY.md. Repeat once a month.

#### R10 · Client app builds point at the real server · Leon

- **Why:** devops.md: workflow builds are demo-on unless `MZ_DEMO=0`; the test link fronts the laptop tunnel.
- **Size:** S (15 minutes) · **Owner:** Leon · **Needs:** R6, R1.
- **What it covers:** repository variables `MZ_API_URL` and `MZ_DEMO=0`; stop the tunnel, and turn off or repoint the Vercel test link. iPhone users use the web app (Add to Home Screen) for now.

#### R11 · Health, backup and start-up checks in the code, and a correct DEPLOY.md

- **Why:** devops.md gaps 1, 2, 5, 6, 9, 10 and Handoff; security.md SEC14. `/health` answers "ok" without touching the database (`app.ts:202`), so a monitor stays green while the database is broken.
- **Size:** S · **Owner:** code · **Needs:** R1.
- **Rules:**
  - R11-BR1 (Proposed, devops.md): `/health` runs one small database query. If it fails, `/health` answers 503 with `ok: false`.
  - R11-BR2 (Proposed, devops.md): each daily backup copy is checked (`PRAGMA integrity_check` or `quick_check`). A copy that fails is kept, marked as bad, and reported in Platform → Errors (which emails `ALERT_EMAIL`).
  - R11-BR3 (Proposed, devops.md gap 5): in production, when email (`SMTP_URL`, `MAIL_FROM`, `PUBLIC_URL`) or the operator details (`OPERATOR_NAME`, `OPERATOR_NUI`, `OPERATOR_IBAN`) are missing, the server logs a warning at start, and Platform → Clients shows which ones are missing. It still starts.
  - R11-BR4 (Proposed, SEC14): the server refuses to start with the public development JWT secret when it listens on anything other than the local machine.
  - R11-BR5 (Proposed, devops.md): DEPLOY.md is corrected: (1) build on the server is the main path until an image is published; (2) restore = stop, delete `-wal` and `-shm`, copy, `chown node:node`, start, `db-check`; (3) the operator login is set up in step 4; (4) a manual backup before every update until R1 is merged; (5) "a tunnel only ever in front of the Docker image, never `npm run dev`"; (6) server plan and price updated (D12).
- **Acceptance:**
  - R11-AC1: Given a server whose database can't be read, when `/health` is called, then it answers 503 and `ok: false`.
  - R11-AC2: Given a damaged backup copy, when the daily backup runs, then Platform → Errors lists it once.
  - R11-AC3: Given a production server with no `SMTP_URL`, when it starts, then the log says so, and Leon sees "Email is not set up" in Albanian or English on Platform → Clients.
  - R11-AC4: Given the development secret and `HOST=0.0.0.0`, when the server starts, then it stops with a clear message.
  - R11-AC5: Following the corrected restore steps on a copy brings the server back with `db-check` passing (proved in R9).

#### R12 · Import shops from a spreadsheet

- **Why:** research.md "must-have gap: shop import"; README "no shop import"; commercial.md (Leon does onboarding by hand today). A distributor has 50–500 shops. Today only products can be imported (APP-GUIDE Products).
- **Size:** M · **Owner:** code · **Needs:** R3 (no tier or credit columns). Decision D6.
- **Rules:**
  - R12-BR1 (Spec: APP-GUIDE Products "Import" and `routes/products.ts:130`): the shop import works like the product import: a CSV from Excel or Sheets, Albanian or English headers, checked first (a dry run shows what will happen), then all-or-nothing. At most 5,000 rows.
  - R12-BR2 (Spec: APP-GUIDE Businesses, who may add a shop): the Owner and the General Manager may import (`adm.users` or `ord.approve`, as `POST /businesses`). Finance, Warehouse, Drivers and shops may not.
  - R12-BR3 (Proposed): columns are the shop's details only: name, NUI, VAT number, address, city, phone, email, and "Individual (final consumer)" yes/no. No tier and no credit limit (BR3). Payment terms are not imported; Finance sets them (APP-GUIDE Businesses).
  - R12-BR4 (Proposed): a row whose NUI matches an existing shop updates that shop's details, as a known SKU does for products. A row with no NUI whose name matches an existing shop (ignoring accents and capitals) is an error, so no shop is created twice.
  - R12-BR5 (Proposed): the import creates no portal logins and no money: no balance, no opening balance, no credit. Portal logins are invited from each shop's card, as today.
  - R12-BR6 (Proposed): a city typed with or without accents ("Fushe Kosove", "Fushë Kosovë") counts as the same city for driver zones, as zones already do (APP-GUIDE Team).
  - R12-BR7 (Proposed): Export writes the same columns, so a file can go out and back in.
- **Acceptance:**
  - R12-AC1: Given a CSV with 300 new shops and Albanian headers, when the Owner checks it, then the app says "300 new, 0 changed, 0 errors", and nothing is saved until the Owner confirms.
  - R12-AC2: Given a file where row 17 has an invalid NUI, when it is checked, then the app names row 17 and why, and saves nothing.
  - R12-AC3: Given a file with a shop already there (same NUI), when it is imported, then that shop's details change and no second shop exists.
  - R12-AC4: Given a Finance login, when it calls the import, then it gets 403, and its screen has no Import button.
  - R12-AC5: Given an import of 5,000 rows (over 1 MiB), when it is sent, then it is accepted.
  - R12-AC6: Given a driver with the zone "Fushë Kosovë", when shops are imported with "fushe kosove", then their picked orders go to that driver.

#### R13 · Plan prices written without VAT (only if D8 is "b")

- **Why:** commercial.md decision 1. `plan_price` is stored VAT-included and `OPERATOR_VAT_RATE` defaults to 0. When Leon passes €30k and registers for VAT, 18% of each price goes to the state unless prices are quoted without VAT.
- **Size:** S · **Owner:** code · **Needs:** D8, R14 (the accountant's advice).
- **Rules:**
  - R13-BR1 (Proposed, D8 "b"): Leon's prices are the price without VAT (€49, €99, €199). When `OPERATOR_VAT_RATE` is 0, the subscription invoice shows €49 and "VAT not charged" with the reason the accountant gives. When it is 18, the invoice shows €49 + €8.82 VAT = €57.82.
  - R13-BR2 (Spec: FISCAL.md §2): the subscription invoice shows the seller's and buyer's NUI and the VAT per rate, as a tax invoice must.
  - R13-BR3 (Proposed): existing workspaces keep the amount they agreed; Leon changes each one on Platform → Clients.
- **Acceptance:**
  - R13-AC1: Given `OPERATOR_VAT_RATE=18` and a €49 plan, when the monthly invoice is made, then it reads €49.00 + €8.82 VAT = €57.82, in Albanian and English.
  - R13-AC2: Given `OPERATOR_VAT_RATE=0`, when it is made, then it reads €49.00 with no VAT line and the exemption note.

#### R14 · A company, a bank account and an accountant · Leon

- **Why:** commercial.md blocker 1. Nothing can be invoiced without it.
- **Size:** M (outside time: registration at ARBK, bank opening) · **Owner:** Leon · **Needs:** D9.
- **What it covers:** register the business (form per D9); open a business bank account with an IBAN; find an accountant (assumption: about €50–100 a month, or do it himself while under €30k); ask the accountant: (1) is a software subscription "services" (9% of gross receipts)? (2) which company form? (3) should prices be quoted without VAT (D8)? (4) is the Magazin subscription invoice valid as a Kosovo tax invoice?

#### R15 · Terms, privacy text and data-processing agreement, read by a lawyer · Leon

- **Why:** commercial.md blockers 2–3; devops.md decision 5; earlier decision "tell Leon a lawyer should read it". The texts exist (APP-GUIDE "Terms and privacy", Kosovo Law 06/L-082) but nobody has reviewed them.
- **Size:** M (outside time) · **Owner:** Leon · **Needs:** R14 (the company's name goes in the texts). Decision D10.
- **What it covers:** a lawyer reads the Terms, the Privacy Policy, a data-processing agreement (the distributor controls its shops' data; Magazin processes it), and a one-page Albanian order form. They must cover: the 14-day read-only rule, "data never deleted for late payment", refunds on a prepaid year, the 30-day workspace deletion (R1), where the server is (an EU country, D12), the outside services that touch data (email provider, backup bucket, later any AI service), and **who keeps the invoices after a client leaves** (FISCAL.md: deleting a workspace removes its fiscal register; the client must download its export first).

#### R16 · Operator details and the first test invoice · Leon

- **Why:** commercial.md blocker 1 and 7; devops.md go-live step 5. `OPERATOR_*` is unset.
- **Size:** S (30 minutes) · **Owner:** Leon · **Needs:** R6, R7, R14.
- **What it covers:** `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL`, `OPERATOR_NUI`, `OPERATOR_BANK`, `OPERATOR_IBAN`, `OPERATOR_VAT_RATE`; Leon's operator login; one test invoice to a test workspace, printed, marked paid, then voided. A weekly routine: check the bank, press "Mark paid".

#### R17 · A support promise · Leon

- **Why:** commercial.md blocker 6; research.md "reachable support by phone or WhatsApp".
- **Size:** S · **Owner:** Leon · **Needs:** nothing.
- **What it covers:** one business phone or WhatsApp number; hours (for example Monday–Saturday 8:00–17:00); a first answer the same working day for Start and Biznes, the same day for Pro (BR1). It promises effort, not an uptime percentage: one server can't back up "99.9%". It is written in the Terms (R15) and on the price page.

#### R18 · Field check and a hands-on look at Klikont · Leon

- **Why:** research.md decision 3: no distributor was ever asked. verification.md: Klikont lists "Porosi online B2B"; what it does is unknown, so the "shop portal" advantage can't go in a sales deck yet.
- **Size:** S (a week of calls and visits) · **Owner:** Leon (a `/team` research run can prepare the questions) · **Needs:** nothing. Decisions D5, D7.
- **What it covers:** 5–10 distributors from the prospect list (Argo Drinks, Liridoni Distribution, Kosmonte Foods, Sirius Wine, Lufi, EMONA, …). Ask: what they use now and pay; how shops order (phone, WhatsApp, Viber); what their accountant needs; how many shops and staff; whether they sell by weight or take back unsold goods. A free Klikont account (Falas, €0) or a demo to see what "Porosi online B2B" does. Then a one-page pitch: "the distributor's order pipeline, next to your accounting" (D5).
- **Done when:** the answers are written down, and Phases 2–3 are re-ordered by them.

#### R19 · A pilot letter (if D4 chooses a pilot) · Leon

- **Why:** commercial.md decision 4 and risk "trust".
- **Size:** S · **Owner:** Leon (a `/team` run can draft it in Albanian and English) · **Needs:** R6, R8.
- **What it covers:** one page: free for 60 days, the end date, the price after it (€49 a month, BR1), what the client gets (support hours, export of its data at any time), what Leon may use (a reference or a quote, only with permission). The Terms and Privacy accept dialog in the app still applies.

### Phase 2 · The first 3 months with clients

Each feature item gets a design shown to Leon before it is built (BR6).

#### R20 · Export for the accountant (approved feature 13)

- **Why:** research.md "the must-have gap"; buyers expect it before switching; it lets Magazin work next to Klikont or any accounting tool. VAT books already export CSV (FISCAL.md §2a), but payments, credit and shop balances do not come in one place.
- **Size:** M · **Owner:** code · **Needs:** R18 (ask the pilot's accountant what they import). Decision D14.
- **Rules:**
  - R20-BR1 (Proposed): Finance and the Owner (`fin.vat`) download one file set for a month: the sales book (invoices and credit notes), the purchase book, payments received (date, shop, NUI, invoice, method, amount), shop credit movements, and each shop's balance at the month's end.
  - R20-BR2 (Leon, BR5): amounts owed and paid include VAT; taxable amounts are shown without VAT, with the VAT per rate, as in the VAT books.
  - R20-BR3 (Spec: FISCAL.md §2a): the files use the documents as frozen at issue (names, NUI, VAT numbers), never today's shop details.
  - R20-BR4 (Proposed): the first version is plain CSV that Excel opens correctly (UTF-8 with Albanian letters, a decimal comma choice). A named import format for one accounting program comes later, once a pilot's accountant names it (to ask about: Klikont, Pantheon, Minimax, Odoo; their use in Kosovo is not confirmed).
  - R20-BR5 (BR4): Warehouse, Drivers and shops can't download it.
- **Acceptance:**
  - R20-AC1: Given October with 120 invoices, 4 credit notes and 90 payments, when Finance downloads October, then the files list exactly those, and the totals match the VAT books and the invoice list.
  - R20-AC2: Given a shop whose address changed in November, when October is exported, then the October invoices show the old address.
  - R20-AC3: Given a Warehouse login, when it asks for the export, then it gets 403.
  - R20-AC4: Given a file opened in Excel set to Albanian, when it opens, then "ë" and "ç" show correctly and amounts are numbers.

#### R21 · Stronger protection against password guessing (SEC12)

- **Why:** security.md SEC12 (low, "first month"): 100 IPs can try about 3,200 passwords an hour on one account; the minimum password is 8 characters.
- **Size:** S · **Owner:** code · **Needs:** R1.
- **Rules:**
  - R21-BR1 (Proposed, SEC12): after 20 failed sign-ins on one account from any IPs within 15 minutes, each further try on that account waits a few seconds, or asks for a one-time code sent by email (when email is on).
  - R21-BR2 (Proposed, SEC12): a new or changed password that is in a list of the 10,000 most common passwords is refused, with a message in Albanian or English.
  - R21-BR3 (Proposed): the real user is never locked out for good; the reset link always works.
- **Acceptance:**
  - R21-AC1: Given 25 wrong passwords for one email from 25 IPs, when the 26th try comes, then it is slowed or asks for a code.
  - R21-AC2: Given "password1", when a user sets it, then it is refused.

#### R22 · Update `nodemailer` (5 moderate advisories)

- **Why:** README Code health: `npm audit` on the API: 0 high, 5 moderate in nodemailer's address parser; the fix is 10.5.0, outside today's range. Low risk (Magazin mails only addresses it stored), "first month".
- **Size:** S · **Owner:** code · **Needs:** R1.
- **Acceptance:** R22-AC1: `cd backend && npm audit --omit=dev` shows 0 issues for nodemailer, and invite, reset and alert emails still send in the API tests.

#### R23 · More than one cash count per driver per day

- **Why:** README gap "one cash count per driver per day". `cash_handovers` is unique per driver and day (`schema.sql:571`). A driver who hands over at noon and goes out again can't hand over the afternoon cash.
- **Size:** M · **Owner:** code · **Needs:** R5.
- **Rules:**
  - R23-BR1 (Proposed): a driver may hand over more than once a day. Each hand-over covers the cash payments not yet counted.
  - R23-BR2 (Spec: APP-GUIDE "Driver cash", feature 3 decision 1A): Finance counts each hand-over; a shortfall is only recorded.
  - R23-BR3 (Spec: APP-GUIDE Invoices "Undo a payment"): a door payment can be undone until the hand-over that holds it is counted.
- **Acceptance:**
  - R23-AC1: Given a driver who handed over €300 at 12:00 and Finance counted it, when the driver collects €200 more and hands over again, then Finance sees a second count of €200 for the same day.
  - R23-AC2: Given the morning count, when Finance tries to undo a morning payment, then it is refused; an afternoon payment can still be undone.

#### R24 · Android app in Google Play · Leon + code

- **Why:** devops.md step 13. Today all Android builds are debug test builds and no release key exists.
- **Size:** M (3–4 hours, plus Google's review) · **Owner:** Leon (account US$25 once, key, secrets) · **Needs:** R10. Decision D10.
- **What it covers:** create the release key once and keep it in two safe places; add the 4 secrets; choose the final app id before the first upload (it can't change later); privacy URL and data-safety form; upload the AAB. verification.md: new personal Google accounts must pass a testing period before publishing, which may add days or weeks.

#### R25 · Van sales with one willing client · Leon

- **Why:** research.md "pilot van sales with one willing client"; approved feature 4 is built but behind `VAN_SALES=on`.
- **Size:** S · **Owner:** Leon (server setting) · **Needs:** a client that sells from the van.
- **Note:** the flag is per server, so it turns van sales on for every client on that server. If only one client wants it, a per-workspace switch is a small code item for a later run.

### Phase 3 · Growth

The order inside this phase is a proposal; R18's answers decide it. Items R27–R30 open dairy, bakery and fresh-food distributors (README market notes). Each item gets a design shown to Leon first (BR6); the rules below are the starting point for that design.

#### R26 · Orders read from email, WhatsApp and voice notes (approved feature 10)

- **Why:** research.md pattern 5 and "possible differentiator": only Orderlion sells this (Inbox add-on); Magazin already reads pasted messages (APP-GUIDE Orders). Kosovo's ordering habit by WhatsApp/Viber is likely but not confirmed.
- **Size:** L · **Owner:** code · **Needs:** R15 (the AI or speech service must be named in the data-processing agreement).
- **Rules:**
  - R26-BR1 (Spec: APP-GUIDE Orders): a forwarded message becomes a draft order, with unsure lines marked for a person to check. Nothing is placed without a person confirming.
  - R26-BR2 (BR9): the outside service's key is empty in `.env.example`; without it, the feature is off and pasting works as today.
  - R26-BR3 (Proposed): a message is matched to a shop by its sender (email or phone number saved on the shop); an unknown sender goes to a list for the manager.
- **Acceptance:** R26-AC1: Given a shop's email "20 arka peja, dy raki", when it arrives, then a draft for that shop appears with 2 lines. R26-AC2: Given no key set, when the server starts, then the feature is hidden and nothing fails.

#### R27 · Sales agents: visits, check-in and targets (approved feature 5; "sales-agent role")

- **Why:** README market notes: dairy, bakery and fresh-food distributors work through sales agents who visit shops; research.md: Pepperi, Orderlion Sales Pro and Repsly sell this.
- **Size:** L · **Owner:** code · **Needs:** R18.
- **Rules:**
  - R27-BR1 (Proposed): a new staff role, "Sales agent" (agjent shitjeje), takes orders for the shops given to them and records visits. It counts as a staff login for the plan (BR1).
  - R27-BR2 (Proposed): the location is taken only at check-in and check-out of a visit, never tracked all day, and the agent sees that it is taken.
  - R27-BR3 (Proposed, to decide in that run): what money the agent may see (for example what a shop still owes, to collect it). Cost prices stay hidden (BR4 by analogy).
- **Acceptance:** R27-AC1: Given an agent with 20 shops, when they open the app, then they see only those 20. R27-AC2: Given another agent's shop, when the agent asks for it, then the API answers 404.

#### R28 · Selling by weight (for example 2.5 kg)

- **Why:** README market notes: fresh food, dairy and meat sell by weight. Every quantity in Magazin is a whole number today (`schema.sql:240` and others).
- **Size:** L (orders, stock, reservations, invoices, returns, van) · **Owner:** code · **Needs:** R18.
- **Rules:**
  - R28-BR1 (Proposed): a product can be "sold by weight" (kg); its quantity accepts up to 3 decimals, typed as "2,5" or "2.5".
  - R28-BR2 (Spec: FISCAL.md §2): the invoice shows the quantity with its unit (kg) and the price per kg.
  - R28-BR3 (Proposed, to decide in that run): when the weighed amount differs from the ordered one, the warehouse enters the real weight at picking and the invoice uses it.
- **Acceptance:** R28-AC1: Given cheese at €8.40/kg, when a shop orders 2.5 kg, then the line is €21.00 and stock drops by 2.5 kg.

#### R29 · Taking back unsold goods from earlier deliveries

- **Why:** README market notes: bakeries and dairy take back what a shop did not sell. Today returns happen only at the delivery of that same order (APP-GUIDE Returns).
- **Size:** M · **Owner:** code · **Needs:** R18.
- **Rules:**
  - R29-BR1 (Spec: FISCAL.md §2, BR8): goods taken back get a credit note that references the invoice of the delivery they came from, at that line's price.
  - R29-BR2 (Spec: magazin-domain "Returns"): stock moves only when the warehouse checks them; expired or damaged goods never go back to stock.
  - R29-BR3 (Proposed): goods can be taken back up to a set number of days after their delivery (set by the Owner).
- **Acceptance:** R29-AC1: Given 10 yogurts delivered Monday on INV-2027-00012, when the driver takes back 3 on Thursday, then CN-… for 3 yogurts references INV-2027-00012 and the shop owes 3 × the price less.

#### R30 · Lots and expiry dates, first-expiring first out (approved feature 6)

- **Why:** research.md: must-have for dairy and fresh, nice for drinks; Odoo has it.
- **Size:** L · **Owner:** code · **Needs:** R28 if fresh food comes first.
- **Rules:** R30-BR1 (Proposed): received stock can carry a lot and an expiry date; picking suggests the lot that expires first. R30-BR2 (Proposed): the warehouse sees lots expiring within N days.
- **Acceptance:** R30-AC1: Given two lots expiring 1 March and 1 April, when an order is picked, then the 1 March lot is suggested.

#### R31 · Supplier purchase orders and reorder suggestions (approved feature 7)

- **Why:** research.md "nice-to-have"; Klikont has a Purchases module (Blerjet).
- **Size:** L · **Owner:** code · **Needs:** nothing.
- **Rules:** R31-BR1 (Spec: APP-GUIDE Products "par level", "Reorder qty"): products under their par level are suggested with their reorder quantity. R31-BR2 (BR4): only roles that see cost prices see purchase prices on a purchase order; the warehouse receives against it without prices.
- **Acceptance:** R31-AC1: Given 3 products under par, when the Owner opens suggestions, then a draft order to their supplier lists those 3.

#### R32 · Online payment, Raiffeisen Pay-By-Link first (approved feature 9)

- **Why:** approved feature; research.md "nice-to-have"; commercial.md: taking a share of payments may need a licence.
- **Size:** L · **Owner:** code + Leon (bank contract per distributor, lawyer) · **Needs:** R15.
- **Rules:** R32-BR1 (Proposed): each distributor uses its own bank contract; money goes straight to the distributor; Magazin takes no share without a lawyer's OK. R32-BR2 (Spec: magazin-domain "Money"): a paid link books a payment on that invoice, like a bank transfer.
- **Acceptance:** R32-AC1: Given a shop that pays an invoice by link, when the bank confirms, then the invoice shows the payment and the shop's balance drops.

#### R33 · More than one warehouse (approved feature 11)

- **Why:** research.md: "blocker for larger distributors"; Klikont has it.
- **Size:** L · **Owner:** code · **Needs:** R18 (only if a prospect needs it).
- **Rules:** R33-BR1 (Spec: CLAUDE.md Rules): every stock change still writes an `inventory_movements` row, now with its warehouse. R33-BR2 (Proposed): each order is picked from one warehouse.

#### R34 · "You usually order" suggestions (approved feature 12)

- **Size:** M · **Owner:** code · **Needs:** nothing.
- **Rules:** R34-BR1 (Proposed): the shop's cart suggests products from its last orders that it has not ordered this time; it uses only that shop's own orders.
- **Acceptance:** R34-AC1: Given a shop that ordered Peja every week, when its cart has no Peja, then Peja is suggested. Another shop's orders never shape it (CAC1).

#### R35 · Loyalty points (approved feature 14)

- **Size:** M · **Owner:** code · **Needs:** nothing.
- **Rules:** R35-BR1 (Proposed): points are earned on paid invoices, not on orders. R35-BR2 (Spec: FISCAL.md §2, BR8): points used become a discount on a new invoice, never a change to an issued one.

#### R36 · A product's place in the warehouse (proposed, waiting for Leon)

- **Why:** Leon's earlier session (2026-10-23): today the place is made up from the category and SKU.
- **Size:** S · **Owner:** code · **Needs:** Leon's OK on the earlier design (one short text such as "C-2"; "auto" when empty).

#### R37 · Emailed reset links for shops and drivers; second factor for the Owner (SEC13, SEC12 later)

- **Why:** security.md SEC13 (accepted for now): a General Manager can reset a shop's or a driver's password, see the temporary one and sign in as them.
- **Size:** M · **Owner:** code · **Needs:** R7.
- **Rules:** R37-BR1 (Proposed): when email is on, a reset by a manager sends a link to the person and never shows a password. R37-BR2 (Proposed): the Owner can turn on a code app (TOTP) as a second step at sign-in.

#### R38 · iPhone app in the App Store, signed desktop apps · Leon + code

- **Why:** devops.md steps 14–15. Until then the web app works on iPhone and computers.
- **Size:** M · **Owner:** Leon (Apple US$99 a year; a Windows certificate, price not confirmed) · **Needs:** clients asking for it. Decision D10.

#### R39 · Europe and the diaspora, in steps

- **Why:** README market notes: diaspora-run wholesalers in Germany, Austria and Italy first; rivals there are Choco and Orderlion (prices hidden).
- **Size:** L (several runs) · **Owner:** Leon (legal) + code · **Needs:** Kosovo working first (about 10+ clients).
- **Steps:** GDPR papers (a data-processing agreement under the EU rules, a record of processing); a full data export in a standard format (EU Data Act); EU e-invoicing (Germany already requires businesses to receive structured e-invoices; to confirm before planning); German and Italian texts; country VAT and invoice rules per country.

#### R40 · Price-page and sales material · Leon

- **Why:** research.md pattern 6: a public flat price is itself an advantage against tools that hide prices.
- **Size:** S · **Owner:** Leon (a `/team` run can draft it) · **Needs:** R17, R18, D5.
- **What it covers:** a public page with the three plans, "shops free", the support promise, and the one-page pitch from R18. No Pepperi, Repsly or Choco per-user price in it (verification.md: not confirmed).

## Out of scope

- Building or merging anything in this run. Each item is its own run or merge, after Leon's review.
- ATK-certified consumer fiscal receipts. B2B tax invoices don't need them (BR7); Magazin does not sell to consumers.
- Albania's and North Macedonia's fiscal rules. They are not in the spec.
- Shop tiers, credit limits and credit holds (BR3).
- Any change to Leon's plan prices or billing flow (BR1, BR2).
- A general ledger, payroll or HR. Magazin works next to the accountant's tool (R20).
- Importing opening balances (old debts of shops). They touch money and invoices and need their own design: an issued document, not a typed balance.
- An uptime percentage (SLA) in contracts.
- The leftover risk of a sign-in flood from many IPs after R1: sign-ins slow down, the rest of the API keeps answering (security.md, accepted).
- Keeping a deleted client's invoices on Magazin's server for the legal retention period. The client keeps them through its export (R1, R15).

## Decisions needed

Leon's README decisions already answer: the plan prices, the billing flow, tiers and credit limits, money visibility for drivers and warehouse, and "design before build". They are not asked again.

**D1 · Who may deliver an order? (security.md D1, SEC6, item R5)**
- (a) Only the assigned driver, the Owner, or a login with `log.assign`. Anyone else gets `403 NOT_YOUR_DELIVERY`. A swap on the road goes through the Owner's "change driver".
- (b) Any driver may deliver, but the order moves to them first, with a "taken over from A" event. Warehouse is refused.
- (c) Keep it as it is.
- **Recommended: (a).** It matches the App Guide ("they can't take or pass on a delivery") and Leon's rule that only the Owner changes drivers. It is the smallest change, and it closes the fake-delivery and fake-returns paths. Choose (b) only if drivers must swap without calling the Owner. Never (c).

**D2 · Limit on cash typed at the door (SEC6 fix 3, item R5)**
- (a) Refuse cash above what is due unless the app says the driver confirmed it (`allowCredit: true`, sent after the warning the app already shows).
- (b) A fixed ceiling, for example what is due + €500.
- (c) Both.
- **Recommended: (a).** It uses the warning drivers already see and still lets a shop pay ahead. A fixed ceiling can block a real case, such as a shop paying old invoices in cash.

**D3 · Merge `fix/phase-b` now, and the merge order (security.md D2, devops.md decision 3)**
- (a) Merge now with the SEC9 fix, then plan limits, then remove-tiers, then the full-flow suite (R1 → R2 → R3 → R4), then R5.
- (b) Merge `fix/phase-b` as it is, fix SEC9 later.
- (c) Wait.
- **Recommended: (a).** It fixes the only high finding and four medium ones, and it is tested. Without SEC9 the 30-day deletion silently never runs for some workspaces. The order puts the security fixes first and the branch that clashes with remove-tiers last.

**D4 · First clients: a free pilot, or paid from day one? (commercial.md decision 4)**
- (a) 1–2 free pilots of 60 days with a written end date (R19), then the normal price.
- (b) Paid from day one, setup free with a year paid ahead.
- **Recommended: (a).** A new vendor holding a whole order book needs trust, and a pilot can start before the company and lawyer are done. Keep it to 1–2, with an end date, so it does not become free forever.

**D5 · How to position against Klikont (research.md decision 1)**
- (a) Compete on price.
- (b) "The distributor's order pipeline": shop portal, approvals, drivers, cash and empties, working next to the client's accounting tool.
- (c) Lower Start below €49.
- **Recommended: (b), after the hands-on look in R18.** Klikont gives accounting and payroll for the same €49, so price alone won't win. Option (c) also conflicts with Leon's prices. Klikont shows no drivers, delivery, approvals or empties, but it lists "online B2B orders", so don't claim "only we have a shop portal" until R18 checks it.

**D6 · Which market gaps to close before the first paid client (research.md decision 2)**
- (a) Shop import (R12) before; the accountant export (R20) in the first 3 months, built with the pilot's accountant.
- (b) Both before (research.md's suggestion).
- (c) Also FEFO and multi-warehouse before.
- **Recommended: (a).** Shop import is cheap and needed on day one. The accountant export needs to know what the accountant's software imports, and nobody knows that yet; the VAT books CSV covers the legal minimum until then. FEFO and multi-warehouse wait for dairy or larger firms.

**D7 · A field check of 5–10 distributors before building beyond Phase 1 (research.md decision 3, item R18)**
- (a) Yes, during Phase 1.
- (b) No, build the approved list in order.
- **Recommended: (a).** There is no interview data at all. One week of calls decides the order of about 20 items in Phases 2–3.

**D8 · Are plan prices written with or without VAT? (commercial.md decision 1, item R13)**
- (a) Keep VAT-included, and register for VAT at €30k.
- (b) Write prices without VAT from day one (€49 + VAT). While Leon is not VAT-registered, no VAT is added.
- (c) Stay under €30k as long as possible.
- **Recommended: (b).** Distributors are VAT-registered and get the VAT back, so it costs them nothing, and Leon does not lose about 15% when he passes €30k. The amounts stay Leon's; only the wording changes. Ask the accountant first (R14).

**D9 · Company form (commercial.md decision 2, corrected by verification.md)**
- (a) Individual business (biznes individual).
- (b) Limited company (SH.P.K.).
- Note: under €30k a year, both most likely pay the same gross-receipts tax (9% for services), so tax is not the reason to choose.
- **Recommended: ask the accountant, leaning to (b).** A limited company keeps Leon's own money apart if something goes wrong with clients' data, and companies often trust it more in a contract. This is an assumption to confirm.

**D10 · What to spend before launch (commercial.md decision 3, devops.md decisions 4 and 5)**
- (a) Spend only on the lawyer (one-off, assumed €300–800), the domain and the server. Web app only; Android in Phase 2 (R24); iPhone and desktop signing when clients ask (R38).
- (b) Also buy Google Play, Apple and Windows signing now.
- **Recommended: (a).** The web app works on every phone and computer. The contract is a real blocker; the stores are not.

**D11 · How the server gets the app (devops.md decision 1)**
- (a) Build on the server from a git checkout.
- (b) Pay a small GitHub Actions budget so the image is published.
- (c) Build on the laptop and push the image.
- **Recommended: (a).** Free and simple for 1–40 clients. Revisit when one-command updates matter.

**D12 · Which server (verification.md correction 7)**
- (a) Hetzner CX23 (about €7 a month with backups), if it can be ordered on the day.
- (b) Hetzner CPX22 in Germany (€19.99 + backups, about €24).
- (c) Hetzner CPX22 in Helsinki (€16.99 + backups, about €20).
- **Recommended: try (a); if it is still unavailable, (b).** Germany is closer to Kosovo than Helsinki, and the difference is €3–4 a month. Both are in the EU, which the privacy text can say.

**D13 · Where off-site backups go (devops.md decision 2)**
- (a) Cloudflare R2, 10 GB free, free download.
- (b) Backblaze B2, 10 GB free.
- (c) Hetzner Storage Box (about €3–4 a month, price not checked).
- **Recommended: (a).** Free, and getting a copy back costs nothing. Encrypt before upload. (b) is as good; (c) keeps everything at one company, which is what an off-site copy should avoid.

**D14 · How the accountant gets the data (item R20)**
- (a) Finance downloads monthly files and sends them.
- (b) A read-only "Accountant" login.
- **Recommended: (a) first.** It is smaller, it does not use a staff login of the plan, and it works with any accountant. Add (b) if several accountants ask for it.

## Decisions

Made at decision point A by the orchestrator; details in [`decisions.md`](decisions.md), each waiting for Leon's review.

- D1: A, only the assigned driver, the Owner or `log.assign` delivers (follows Leon's driver-zones decision).
- D2: A, cash above what is due needs `allowCredit: true`.
- D3: A, merge #88 (with the SEC9 fix) → #90 → #94 → #95, then build R5. Leon merges.
- D4 ⚠: A, 1–2 free 60-day pilots with a written end date.
- D5: B, "the distributor's order pipeline", next to the client's accounting tool; no "only we have a shop portal" claim before R18.
- D6: A, shop import before the first paying client; the accountant export in the first 3 months.
- D7: A, a field check of 5–10 distributors during Phase 1.
- D8 ⚠: B, prices written without VAT; nothing changes until Leon registers for VAT; R13 waits for the accountant.
- D9 ⚠: Blocked, needs Leon (company form; leaning to SH.P.K., confirm with an accountant).
- D10: A, spend only on the lawyer, domain and server; web app first.
- D11: A, build the image on the server.
- D12: try Hetzner CX23, else CPX22 in Germany.
- D13: A, Cloudflare R2 free tier (or B2), encrypted before upload.
- D14: A, monthly files from Finance.

## Assumptions

- The readiness percentages and phase durations are my judgement from the five reports, not measurements.
- Leon merges the PRs himself: earlier sessions could not merge (blocked). A coding session prepares each merge.
- `fix/phase-b` contains what security.md describes (security.md read the branch; devops.md could not diff it).
- The cart opener (a div) may already be fixed on `test/e2e-full-flow`; R4-AC3 checks it.
- The domain skill says Drivers hold `log.assign`; the App Guide and `permissions.ts` say it is the Owner's now. I followed the App Guide (R5).
- Costs not confirmed by any source (domain, accountant, lawyer, company registration, Windows signing, Brevo's free limit) are kept as rough guesses and marked so.
- Google Play's testing period for new personal accounts may delay R24; it was not checked.
- Profit figures use the verifier's recomputed base and conservative scenarios. The extra hosting cost (about €0.2k a year) is noted, not built into the tables.
- A future Sales agent role counts as a staff login for the plans, like the four roles in BR1.
- The "about 721 distributors" (ARBK codes 4634 + 4639) comes from a third-party mirror of ARBK; "active" is not defined there.
- Kosovo's record-keeping period for invoices after a client leaves is a lawyer question (R15); I did not check it.

## Handoff

- **Orchestrator (decision point A):** put D1–D14 in `decisions.md`. D1, D3 and D4 matter first: they unblock Phase 0 and the pilot.
- **Designer:** nothing in Phase 0 except R5's refusal message on the driver's phone ("This delivery belongs to another driver", Albanian and English). R12 follows the product import screens. Every Phase 2–3 feature needs a design shown to Leon (BR6).
- **Architects:**
  - R5: `/orders/:id/deliver` in `backend/src/routes/orders.ts` (around lines 500–561): the driver check, the cash rule, the new error codes `NOT_YOUR_DELIVERY` and `CASH_ABOVE_DUE`, and the outbox handling in `src/prototype/outbox.ts`.
  - R11: `/health` in `app.ts:202`, the copy check in `backup.ts`, the start-up checks in `server.ts`.
  - R12: a new `POST /businesses/import` like `POST /products/import`, guarded like `POST /businesses`.
  - R23: removes `UNIQUE (workspace_id, driver_user_id, day)` from `cash_handovers`; it needs a migration in `db.ts`.
  - R28 touches every integer quantity column.
- **QA:** every code item must meet CAC1–CAC7 plus its own ACs. For R1 and R5, the refusal tests (wrong driver, warehouse, other workspace) are the core. After Phase 0, run the browser golden path and the full-flow suite once on `main`.
- **Leon:** R6–R10 and R14–R19 are yours. Start R14 (company) and R15 (lawyer) first, because they take the longest.
