# Security: client-readiness-roadmap

2026-11-12 · Security review of the committed code at `8c48d17` (`autonomous` = `main` for product code; `main` has since moved to `6aeb063`, which only touches `.claude/skills/team/SKILL.md` and `docs/TEAM.md`). Re-checks the 2026-10-23 findings, compares them with the unmerged branches, and makes a fresh pass over access, auth, abuse and dependencies. Read-only review. No local API was running, so nothing was probed live.

## Summary

- **Tenant and shop isolation still hold.** Every route has a guard: each one is `requirePerm`, `requireAuth`, `requireStaff`, `requireOperator` or a scoped custom guard, except the deliberately public auth and error routes and the dev-only `/_db` viewer. Every lookup by id is scoped to `workspace_id`, and shops are pinned to their own `business_id`. I found no new path from one tenant or shop into another's data.
- **One high finding blocks paying clients: SEC1.** On `main`, one person can freeze the API for every client by flooding the sign-in endpoint. Four medium findings sit on `main` beside it: alert emails, reset emails, the Owner's instant workspace wipe, and phone saves that fail silently. **`fix/phase-b` (PR #88) fixes SEC1 and all four.**
- **New medium finding, fixed on no branch: SEC6.** Any driver, or any warehouse login, can deliver any out-for-delivery order and type any cash amount. The cash lands in the caller's count, while the delivery record names the assigned driver.
- **Verdict: not ready on `main` today. Ready for a first paying client once these are done:** merge `fix/phase-b` (carrying one fix from `test/e2e-full-flow`, see SEC9), decide SEC6, and run the API's `npm audit`. The ops items belong to devops.md.

## Code review (round 1)

### A. The 2026-10-23 findings, re-checked on `8c48d17`

| ID | Finding | Severity | Still on main? | Fixed by |
|---|---|---|---|---|
| SEC1 | Sign-in flood freezes the API | **high** (was medium) | Yes | `fix/phase-b` |
| SEC2 | Unauthenticated `POST /errors` burns the email quota | medium | Yes | `fix/phase-b` |
| SEC3 | "Forgot password?" can flood one inbox and the email quota | medium | Yes (new detail) | `fix/phase-b` |
| SEC4 | Owner's delete-account wipes the workspace at once | medium | Yes | `fix/phase-b` (with the SEC9 caveat) |
| SEC5 | `migrate()` runs before the startup backup | medium | Yes | `fix/phase-b` |
| SEC7 | 30-day JWT, no server-side logout | low | Yes | `fix/phase-b` |
| SEC8 | A shop login with no `business_id` sees every shop | low | Yes, but not reachable through the API | `fix/phase-b` |
| SEC10 | Offline outbox says "saved" when storage is full | medium (integrity) | Yes | `fix/phase-b` |
| SEC11 | `/products/import` stops at about 3,700 rows | low (functional) | Yes | `fix/phase-b` |
| SEC6 | Any driver can deliver another driver's order | medium | Yes | **none** |

**SEC1 · high · sign-in flood freezes the API for every tenant.** Still present.
- Where: `backend/src/auth.ts:39` (`argon2Sync`, about 74 ms with the event loop blocked), `backend/src/routes/auth.ts:155-158`.
- The lockout key is IP + email (`ratelimit.ts:13`), so made-up emails are never locked.
- Attack:
  1. With no account, an attacker sends `POST /api/auth/login` with a different random email each time, about 20–50 a second from one machine.
  2. Each request runs one Argon2id hash (the dummy hash for an unknown email) on the main thread.
  3. Nothing counts failures per IP across emails, so nothing stops it.
  4. The server answers no one else: every company's orders, the drivers' deliveries, and Caddy's health checks all wait. The 2026-10-23 test saw /health go from 4 ms to 413 ms with only 8 connections.
- Why high: one shared server hosts every paying client, and no account is needed.
- Fix (on `fix/phase-b`, `backend/src/auth.ts` and `routes/auth.ts`):
  - the sign-in check runs `argon2` asynchronously on the thread pool, at most 2 at a time;
  - a per-IP failure count (`ip:login`, 30 per 15 min) stops a flood before any hashing;
  - password change and delete-account also verify asynchronously.
- Residual risk after merge: a flood from many IPs still makes real sign-ins wait in the 2-slot queue, but the rest of the API keeps answering. That is acceptable.
- Deployment check: the per-IP cap needs `TRUST_PROXY=1` behind Caddy. Without it every user shares Caddy's address, and 30 typos lock everyone out for 15 minutes. `deploy/docker-compose.yml:17` sets it; the friends test server sets it in `friends.env` (DEPLOY.md:210). Keep it that way.

**SEC2 · medium · unauthenticated `POST /errors` burns the email quota.** Still present.
- Where: `backend/src/routes/ops.ts:32-49`, `backend/src/errors.ts:62-75`.
- Attack:
  1. The attacker sends `POST /api/errors` with `{"message":"x<random>"}`, 30 times every 10 minutes per IP.
  2. Each new message is a new fingerprint, so `maybeAlert` emails `ALERT_EMAIL` every time: about 180 emails an hour from one IP, more with several IPs.
  3. Brevo's free plan (DEPLOY.md) sends 300 a day. Once it is used up, password resets and invites stop for every client that day.
  4. The `error_reports` table also grows without limit, one row per made-up message.
- Fix (on `fix/phase-b`, `errors.ts`):
  - reports from signed-out apps are kept but never emailed;
  - at most 100 new anonymous kinds are kept per hour;
  - the server sends at most `ALERT_MAX_PER_HOUR` (10) alert emails an hour in total.

**SEC3 · medium · "Forgot password?" can flood an inbox and the email quota.** Still present (a detail the earlier audit missed).
- Where: `backend/src/routes/auth.ts:186-200`. The only limit is `assertNotLocked(req.ip, 'forgot')`, 8 per 15 minutes per IP, with no limit per email address.
- Attack: from several IPs, the attacker sends `POST /api/auth/forgot {"email":"owner@client.com"}` again and again. The victim gets a stream of reset emails, and the shared SMTP allowance runs out, as in SEC2.
- Fix (on `fix/phase-b`): at most 3 reset emails per address per 15 minutes, counted whatever the IP (`MAX_RESET_EMAILS`).

**SEC4 · medium · the Owner's delete-account wipes the workspace at once.** Still present.
- Where: `backend/src/routes/auth.ts:292-307` (`deleteWorkspace(ws.id)` at line 299).
- Attack:
  1. Someone with the Owner's password signs in: a stolen phone, a shoulder-surfed password, or a disgruntled co-owner.
  2. They call `POST /api/auth/delete-account` with the password and the workspace name, which shows on every screen.
  3. Every order, invoice, sealed fiscal register entry and shop record is deleted in one transaction.
  4. The only way back is the operator restoring last night's copy, which is on the same disk. Anything since then is lost, and records the client must legally keep are gone.
- Fix (on `fix/phase-b`, `workspace-data.ts`):
  - deletion is scheduled 30 days ahead and the Owner can cancel it;
  - the app shows a banner;
  - the Owner can download a full export first.
- See SEC9 for a bug to carry over when merging.

**SEC5 · medium · `migrate()` runs before the startup backup.** Still present.
- Where: `backend/src/db.ts:122` runs `migrate()` when the module is imported. The first backup runs later, in `server.ts:17` (`scheduleBackups`).
- Effect: a bad upgrade changes the database before any copy of it exists, and the newest copy is up to 24 hours old. This is an operational data-loss risk rather than an attack.
- Fix (on `fix/phase-b`): `copyBeforeUpgrade()` runs `VACUUM INTO pre-upgrade-<time>.db` before changing the structure, and only when there is something to change.

**SEC7 · low · 30-day JWT, no server-side logout.** Still present.
- Where:
  - `backend/src/auth.ts:16` sets the 30-day lifetime;
  - `routes/auth.ts:320` has `POST /auth/logout`, which returns `{ok:true}` and does nothing on the server;
  - `src/api.ts:282` keeps the token in `localStorage`.
- Attack: someone copies a token from a shared shop tablet or a lost laptop after the user tapped "Sign out". The token keeps working for up to 30 days, unless the user changes their password, which bumps `token_version`.
- What limits it on `main` already:
  - a disabled membership is refused on every request (`auth.ts` `authenticate`);
  - a password change ends every session;
  - the strict CSP (`script-src 'self'`) and the absence of any raw HTML rendering in `src/` make token theft through XSS unlikely.
- Fix (on `fix/phase-b`):
  - every token gets a `jti`, and `POST /auth/logout` writes it to `revoked_tokens`;
  - `POST /auth/logout-everywhere` bumps `token_version`;
  - the app sends the logout before dropping the token.

**SEC8 · low · a shop login without `business_id` sees every shop.** Still present in the code, but not reachable through the API.
- Where:
  - `backend/src/routes/orders.ts:173` and `:215`: `businessId` is null, so no shop filter is added;
  - the same pattern appears in `routes/standing.ts:79-82` and `routes/empties.ts:18,23` (falls back to `?businessId=`).
- How it would happen: `workspace_members.business_id` is `ON DELETE SET NULL` (`schema.sql:57`). But businesses are only soft-deleted (`businesses.ts:177`), and that also disables their logins (`:178`). So only a direct database edit or a future hard delete would create such a login.
- Fix (on `fix/phase-b`, `auth.ts` `authenticate`): any `client_user` without a business is refused with 401 on every route. This is the right central fix.

**SEC10 · medium (money integrity) · offline outbox says "saved on this phone" when nothing was saved.** Still present.
- Where: `src/prototype/outbox.ts:56-57`, where `write()` swallows the `localStorage` quota error.
- Effect: on a full phone, a driver's delivery with cash, returns and empties is never queued. The driver believes it was saved, and Finance never sees that cash.
- Fix (on `fix/phase-b`):
  - `keepOnDevice()` drops cached server data to make room;
  - `queueDelivery()` and `keepUnsent()` return `false`, and the driver is told to write it down.

**SEC11 · low (functional) · `/products/import` refuses more than about 3,700 rows.** Still present.
- Where: `backend/src/routes/products.ts:135`, where Fastify's default body limit of 1 MiB applies.
- Fix (on `fix/phase-b`): `bodyLimit: 8 MiB` on this one route only. The 5,000-row cap stays, so this is not a new denial-of-service lever: only `inv.edit` holders can call it.

**SEC6 · medium · any driver, or any warehouse login, can deliver another driver's order and book cash and returns.** Confirmed, and **no branch fixes it**.
- Where: `backend/src/routes/orders.ts:500-561`.
  - The guard is `requirePerm('log.view')`, which Drivers and Warehouse both hold.
  - `loadOrder` checks only the workspace and the shop; nothing checks `o.driver_user_id === req.auth.userId`.
- Correction to the README's note:
  - The cash is **not** booked to the assigned driver. `applyPayment` records `recorded_by = req.auth.userId` (`payments.ts:28`), so the cash lands in the **caller's** count (`cash.ts:46,53`).
  - The `deliveries.delivered_by` row and `orders.driver_user_id` keep naming the **assigned** driver (`orders.ts:519-529`).
  - So the record says driver A delivered, while the cash sits in driver B's count.
- Attacks:
  1. **Driver B, marking an order delivered that never was.** B signs in and calls `POST /api/orders/<A's order>/deliver` with `cashCollected: 0`.
     - A's order is now "delivered" and its stock is gone from the books.
     - The delivery record names A, so when the shop complains, A is blamed.
     - The only trace of B is the order event's actor.
  2. **Driver B, recording returns.** B sends `returns: [...]`, or `exception: 'refused'`, on A's order. `recordReturns` issues credit notes into the sealed register, cutting what the shop owes. With a colluding shop, that is free goods.
  3. **Driver B, or a warehouse picker, inventing cash.** They send any `cashCollected`; nothing caps it (`orders.ts:516`, only `> 0` is checked).
     - Anything above the amount due becomes **shop credit** (`creditOverpaid`, `orders.ts:543`).
     - The shop can later spend that credit on invoices, and the invented cash shows as B's shortfall in B's count.
     - Finance's count catches the shortfall, but only after the credit exists. Finance must then find it and reverse it with `POST /businesses/:id/credit/correct`.
- Why medium: it takes a signed-in staff member of the same company. Order events record who did it, and the daily cash count shows the gap. But it touches money and sealed fiscal documents, and the person a dispute will blame is the wrong one.
- Fix (see Decisions needed, D1):
  1. In `/orders/:id/deliver`, refuse unless the caller is the Owner, holds `log.assign`, or is the assigned driver (`o.driver_user_id === req.auth.userId`). An order with no driver may be taken by the driver delivering it, as today.
  2. Use 404 or `403 NOT_YOUR_DELIVERY` with a stable code, so the phone outbox files it under "couldn't be sent" and does not retry it.
  3. Cap `cashCollected` at a sane multiple of what is due, for example due + €500, or refuse cash above due unless `allowCredit: true` is sent. Credit can still be created, but not by a mistyped zero.
  4. Add tests in `backend/test/` for: another driver gets the refusal; warehouse gets the refusal; the assigned driver succeeds.

### B. Fresh findings

**SEC9 · medium (when merging) · `fix/phase-b`'s scheduled deletion can fail and never delete.**
- Where:
  - `fix/phase-b:backend/src/workspace-data.ts`, functions `removeLogin` and `deleteWorkspaceNow`;
  - the fix is on `test/e2e-full-flow:backend/src/routes/auth.ts` (`removeLogin` sets `defer_foreign_keys = OFF` first).
- Problem:
  1. `deleteWorkspaceNow` sets `defer_foreign_keys = ON`, then `removeLogin` runs `DELETE FROM users` inside a `try`.
  2. With checks deferred, the delete never throws, so the `catch` that should anonymise the login never runs.
  3. If the login is still referenced by a row outside the workspace, the foreign-key check fails at commit. One example is `error_reports.user_id`.
  4. The whole deletion rolls back, every hour, and the data is kept past the date the Privacy Policy promises.
- The e2e suite found this in the instant-delete code on its branch; `fix/phase-b` moved that code without the fix.
- Fix: when merging `fix/phase-b`, add `db.pragma('defer_foreign_keys = OFF')` at the top of `removeLogin` in `workspace-data.ts`. Also add the e2e branch's "disable the Owner's other memberships before anonymising" change. Add a test where a deleted workspace's staff login has an `error_reports` row.

**SEC12 · low · password guessing spread over many IPs is not slowed per account.**
- Where: `ratelimit.ts:13`, where the key is IP + email. After `fix/phase-b` there is also an IP-only key, but still nothing per account across IPs.
- Attack: a botnet tries the Owner's email at 8 guesses per IP per 15 minutes. With 100 IPs that is about 3,200 guesses an hour.
- Weak spots: the minimum password is 8 characters (`auth.ts` `MIN_PASSWORD`), there is no breached-password check, and there is no second factor.
- Fix (first month):
  - an account-wide slow-down, for example after 20 failures from any IP, add a delay or ask for an emailed one-time code;
  - refuse the 10,000 most common passwords at set or change time.
- Later: an optional TOTP second factor for the Owner. With SEC4 fixed, an Owner takeover can no longer destroy data instantly, so this is less urgent.

**SEC13 · low · a General Manager can reset a shop's or a driver's password and sign in as them.**
- Where: `backend/src/routes/team.ts:149-166`. `mayManage` allows the `client` role for a General Manager, and the temporary password is returned in the response.
- Effect: the General Manager can place orders as a shop, or deliver as a driver. It is logged (`team.password_reset`), and the real user is signed out, so they notice.
- Fix: accept for now, since it is an admin capability inside one company. Later, use emailed reset links (needs SMTP) instead of showing a temporary password whenever email is on.

**SEC14 · low (deployment hazard) · a development server must never be put behind a tunnel.**
- Where:
  - `backend/src/routes/db-viewer.ts:51-53`: `/_db` is on whenever `NODE_ENV` isn't `production`, and is "local-only" by socket address;
  - `backend/src/auth.ts:13-26`: the dev JWT secret is the public `magazin-dev-secret-change-me`.
- Attack: if someone runs `npm run dev` and points a quick tunnel (cloudflared or ngrok, which connect from 127.0.0.1) at port 3001:
  - `/_db` is open to the internet, with read-only SQL over every tenant;
  - anyone can forge a token for any membership with the public secret.
- Today's friends server runs the Docker image (`NODE_ENV=production`, `DB_VIEWER=off`, `Dockerfile:29`), so this does not apply to it.
- Fix:
  - say it in DEPLOY.md: "tunnels only in front of the Docker image";
  - optionally, have the server refuse to start when the default secret is used and `HOST` isn't loopback.

**SEC15 · info · dependencies.**
- App (repo root): `npm audit` reports 17 issues (2 high: `undici`, `zod`). All of them are `"dev": true` in `package-lock.json`: eslint, typescript-eslint, `@capacitor/cli`/`xcode`, the test tooling. **0 affect the shipped app.**
- API (`backend/`): **not audited.** My shell may only run `npm audit` in the repo root. CI runs `npm audit --omit=dev --audit-level=high` for the API; the orchestrator should run `cd backend && npm audit --omit=dev` once and record the result in the README.
  - Production dependencies: fastify 5, @fastify/cors, @fastify/static, @fastify/compress, better-sqlite3, jsonwebtoken 9, bcryptjs, nodemailer 10.0.16 (pinned).

### C. What I checked and found sound (fresh pass)

- **Guards.** All 111 routes listed by `node scripts/mz.mjs routes` have a guard. The only exceptions are the public auth routes (signup, login, forgot, link, logout), `POST /errors`, and `/_db`, which is dev-only and refused when `NODE_ENV=production`.
- **Tenant scope.** Every `WHERE id = ?` in `routes/` either carries `AND workspace_id = ?` or runs on a row already loaded with that filter. Another tenant's id answers 404.
- **Shop scope.** Shop scoping is in each handler or `load` helper: orders, invoices, credit notes, statement, shop credit, standing orders, returns, empties, businesses and pulse. Shop logins never get `cost_price`, `supplier` or `notes`. Warehouse and Driver logins get no cost or shop money (`seesMoney`).
- **Role escalation.** `mayManage` stops a General Manager from creating, re-roling or resetting anyone with rights they don't hold. A shop login can't be turned into staff through `PATCH /team` (`team.ts:176`). Logins that belong to another workspace can't be reset or renamed.
- **Auth.**
  - The JWT algorithm is pinned to HS256, and production refuses a weak or default secret.
  - Only the membership id in the token is trusted; role, workspace, business and status are re-read on every request.
  - Disabled memberships are refused.
  - Login timing is equalised with a dummy hash.
  - Email links are 32 random bytes, stored as SHA-256, single-use, and expire after 30 minutes (reset) or 7 days (invite).
  - Link URLs come from `PUBLIC_URL`, never from the Host header.
- **Uploads, SSRF, raw SQL, XSS.**
  - There are no file uploads.
  - The only outbound requests go to fixed Google FCM hosts (`push.ts`), so there is no SSRF.
  - Dynamic SQL only builds column lists from server-side allowlists.
  - The app has no `dangerouslySetInnerHTML` or `innerHTML` with data.
  - Email HTML is escaped.
- **Headers and CORS.**
  - The HTML gets a CSP (`script-src 'self'`, `frame-ancestors 'none'`); every response gets nosniff, `X-Frame-Options`, `Referrer-Policy`, COOP and `Permissions-Policy`; HSTS is sent over https.
  - CORS is locked to `CORS_ORIGIN` plus the app origins in production, and auth is a bearer token, so CSRF doesn't apply.
- **Secrets.** Nothing committed. The tracked env files (`.env.development`, `.env.example`, `backend/.env.example`, `deploy/.env.example`) hold placeholders only, and no key or credential patterns appear in `src/`, `backend/src/`, `deploy/` or `docs/`.
- **Backups.** They sit in the data volume (`/data/backups`) and are never served: `@fastify/static` serves only `dist/`. The fact that they are on the same disk is devops.md's to cover.

### D. Verdict

**Blockers before the first paying client**
1. **Merge `fix/phase-b`**, carrying the SEC9 fix. That closes SEC1 (high), SEC2, SEC3, SEC4, SEC5 and SEC10 (medium), and SEC7, SEC8 and SEC11 (low).
2. **Decide and fix SEC6** (D1). It touches cash and sealed credit notes, and it lets the wrong driver take the blame.
3. **Run the API `npm audit --omit=dev`** (SEC15) and confirm 0 high.
4. Ops items from devops.md: `TRUST_PROXY=1`, closed sign-up, off-disk backups, SMTP set so SEC2 and SEC3 matter. Also keep the demo workspace, with its published password, off any server that holds a client.

**Fix in the first month**
- SEC12: account-wide slow-down and a common-password list.
- SEC6 test coverage in `staff-scope.test.ts`, if not done with the fix.
- SEC14: a DEPLOY.md line, and optionally a refusal to start when the default secret is used on a non-loopback host.

**Acceptable risks for now**
- SEC13: a General Manager can sign in as a shop or a driver after a reset. It is logged and visible to the victim.
- Tokens are kept in `localStorage`: the CSP and the absence of raw HTML keep XSS out, and logout revocation comes with `fix/phase-b`.
- A distributed sign-in flood still slows sign-ins, though not the rest of the API, after `fix/phase-b`.
- `feat/plan-limits` and `feat/remove-tiers` change no security boundary. Plan limits apply on `POST /team` and on re-enabling a login; turning a shop login into staff goes through `POST /team`, so it is counted.

## What's done well

- One central `authenticate()` re-reads the membership from the database on every request, so a role change, a disabled login or a password change takes effect at once.
- Tenant and shop scoping is consistent across all 20+ route files, and `tenancy.test.ts`, `exposure.test.ts` and `staff-scope.test.ts` back it. The 2026-10-23 probe (1,540 requests, 0 leaks) still applies, because no product code has changed since.
- Thought through for an attacker inside the company:
  - per-field rights on `PATCH /businesses`;
  - a cost price refused rather than ignored, so a 200/403 difference can't reveal it;
  - idempotency keys scoped to one login;
  - operator routes answer 404 to anyone else;
  - operator emails can't be signed up or invited.
- Production fails safe: no weak JWT secret, sign-up closed by default, DB viewer off, a trust-proxy hop count instead of trusting every `X-Forwarded-For`.
- `fix/phase-b` is a careful, tested fix set. It adds tests in `security.test.ts`, `account.test.ts`, `errors.test.ts` and `backup.test.ts`.

## Decisions needed

**D1. Who may deliver an order (SEC6)?**
- (a) **Only the assigned driver, the Owner, or anyone with `log.assign`; anyone else gets `403 NOT_YOUR_DELIVERY`.** A swap on the road goes through the Owner's "change driver". An order with no driver can be taken by whoever delivers it.
- (b) Any driver may deliver, but the order moves to them first: `driver_user_id` becomes the caller, with a "taken over from A" event, so the record and the cash count agree. Warehouse logins are refused.
- (c) Keep it as it is.
- **Recommended: (a).** It matches Leon's 2026-10 decision that only the Owner changes driver assignment, it is the smallest change, and it closes the fake-delivery and fake-returns paths.
- If Leon wants drivers to swap on the road without phoning the Owner, choose (b). Never choose (c): it leaves the delivery record pointing at the wrong person.
- In every option, also cap `cashCollected` (SEC6, fix 3).

**D2. Merge `fix/phase-b` before the first paying client?**
- (a) **Merge it now, with the SEC9 fix from `test/e2e-full-flow` applied to `workspace-data.ts`.**
- (b) Merge it as it is and fix SEC9 later.
- (c) Wait.
- **Recommended: (a).** It fixes the only high finding and four medium ones, it is already tested, and without SEC9's fix the 30-day deletion silently never happens for some workspaces.
- Merge order: `fix/phase-b`, then `feat/plan-limits`, then `feat/remove-tiers`, then `test/e2e-full-flow`. The README already notes that #95's specs 04–05 clash with #94.

## Handoff

- **Orchestrator:**
  - run `cd backend && npm audit --omit=dev` (my shell can't) and note the result under Code health;
  - put D1 and D2 in decisions.md.
- **devops-engineer:** check `TRUST_PROXY=1` and closed sign-up on every server that will hold a client. The `fix/phase-b` per-IP sign-in cap locks everyone out together without `TRUST_PROXY`.
- **product-manager:** in the roadmap's "before the first client" list, include:
  - merging `fix/phase-b` with SEC9;
  - the SEC6 fix after D1;
  - SEC12 in the first month.
- No code was changed and nothing was committed.
