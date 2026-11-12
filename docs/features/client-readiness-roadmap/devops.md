# DevOps: client readiness (production audit)

2026-11-12. Read: README.md of this folder, docs/DEPLOY.md, docs/MOBILE.md (parts), Dockerfile, deploy/docker-compose.yml, deploy/Caddyfile, deploy/.env.example, backend/.env.example, .github/workflows/{ci,docker,android,ios,desktop}.yml, backend/src/{backup,server}.ts, backend/package.json, grep of mail.ts, errors.ts, app.ts /health. DESKTOP.md was not read in full. The fix/phase-b branch could not be inspected (git branch diffs are blocked in this run), so its claims come from the README only.

## Summary

The repo is well prepared for a production server: one image, Caddy with automatic HTTPS, a health check, daily online SQLite backups, an error list with email alerts, billing, release workflows. But nothing of this runs for real today: the live server is a laptop behind a quick tunnel, backups are on the same disk, the image was never published, mail and OPERATOR_* are unset, and no release key exists. Verdict: not ready for paying clients today. About 1 working day of hands-on setup plus about 1 day of small fixes gets to a reliable 1-40 company setup at roughly EUR 7-9 per month. Real risks beyond setup: untested restore, no off-site backup, a /health check that does not touch the database, and the unmerged phase-b fixes (flood, alert-mail cap, backup before upgrade).

## What the repo provides

- Container: 3-stage Dockerfile, Node 24, non-root user, `/data` volume, HEALTHCHECK on /health every 30 s, `VITE_DEMO` defaults to 0 in the image.
- deploy/docker-compose.yml: app + Caddy, JWT_SECRET/DOMAIN/ACME_EMAIL are required (compose refuses to start without them), TRUST_PROXY=1, log rotation (10 MB x 5), restart unless-stopped. Caddy: HSTS, zstd/gzip, www redirect.
- Backup: `backend/src/backup.ts` uses SQLite's online backup API (safe with WAL), one copy at start and every 24 h, keeps BACKUP_KEEP (compose 30, code default 14), no integrity check of the copy.
- Monitoring: `/health`, Platform -> Errors, email alerts (need SMTP), `db-check.ts`.
- CI: lean (2 jobs on PRs). Docker workflow publishes ghcr.io on push to main and smoke-tests PR builds.

## Could a new server be stood up from DEPLOY.md alone?

Almost, but not as written today. Gaps and wrong steps:

1. **Step 3 depends on an image that does not exist.** The ghcr.io image was never published (Actions billing). Fresh server: `docker compose pull` fails. Workaround that works today: clone the repo on the server and run `docker compose build` (the guide mentions this in one sentence; the build needs RAM, the 4 GB class is fine). Make this the primary path until the image exists.
2. **Restore step (section 7) is probably wrong.** `docker compose cp x.db app:/data/magazin.db` leaves a root-owned file while the app runs as user `node`, so the database may open read-only, and stale `magazin.db-wal` and `-shm` files from the old database stay in `/data` and can be replayed over the restored file. Needs: delete the `-wal`/`-shm` files, `chown node:node`, then start, then `db-check`. Nobody has tested it. Mark as unverified.
3. **Offsite copy is manual.** "Pull a copy now and then" is not a backup plan, and Hetzner backups are a whole-machine snapshot of a live SQLite file (crash-consistent only, usually fine in WAL but not guaranteed).
4. **Server price/size is out of date.** CX22 is no longer the current name; the CX23 rose to about EUR 5.49 ex VAT (EUR 5.99 with IPv4) from 15 June 2026 and was unavailable to order at times ([bitdoze](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/), [Hetzner price notice](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/), checked 2026-11-12). The "+20% for backups" figure is not confirmed; check on Hetzner's page.
5. **PUBLIC_URL, mail and OPERATOR_* are optional in compose**, so a server can start "healthy" with no email, no legal-page operator name and no billing bank. The guide says "recommended", but legal pages and billing need them before the first paying client. No startup warning exists.
6. **Operator login** needs email to be set up first (section 8) but is described after; order is confusing. Create-owner for yourself should be in step 4.
7. **Demo data command** mentions running on a test server only; fine.
8. **No firewall/SSH hardening commands** (guide says do it in the Hetzner console; fine), no swap, no disk alert.
9. **Updates restart without a pre-update backup in the guide** (the phase-b branch adds a copy before upgrades; on `main`, `migrate()` runs before the startup backup, so a bad migration is not covered). Manual workaround: `docker compose exec app npm run backup` before every `pull`.
10. **`/health` returns ok without querying the database**, so an uptime monitor stays green while SQLite is locked or the disk is full. Small code change (one `SELECT 1`), and a free-space check.

## Backups (SQLite specifics)

| Question | Today |
|---|---|
| Where | `/data/backups` in the same volume and disk as the live DB |
| How often | At start and every 24 h (a 24 h timer restarts on every deploy, so the effective gap can be uneven) |
| Retention | 30 files in compose |
| Off-site | No. Only optional Hetzner snapshots and a manual `docker compose cp` |
| Tested restore | No, and the written steps look wrong (above) |
| Size | One full copy per day; fine for 40 companies for a long time (watch disk) |
| Verified copy | No `PRAGMA integrity_check` on the copy |

Proposal (free first): a host cron on the server, daily, copying the newest `/data/backups/*.db` off-site with `rclone` or `restic` to a free-tier object store (Cloudflare R2 free 10 GB, or Backblaze B2 free 10 GB), encrypted. Sources to confirm before choosing: [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/), [Backblaze B2 pricing](https://www.backblaze.com/cloud-storage/pricing) (not fetched in this run; confirm). Add a monthly restore drill on a second machine (laptop) with `db-check`. Keep the Hetzner snapshots as a second layer (about EUR 1-1.5 per month).

## Monitoring

- Uptime: UptimeRobot free, 5-minute check on `/api/health` ([uptimerobot.com](https://uptimerobot.com), free plan limits to confirm). Use the keyword monitor on `"ok":true`.
- Error alerts: built in, but need SMTP_URL + MAIL_FROM + ALERT_EMAIL + OPERATOR_EMAILS. Unset today, so errors are only in the Platform list. Also the unauthenticated `POST /errors` alert flood (finding of 2026-10-23, fixed only on phase-b).
- Alerts if the server mail itself fails: none. UptimeRobot alerts by its own email, which is independent, so keep it.
- Disk space: nothing in the repo. Add a cron `df` check that mails at 80 percent, or use Hetzner graphs only (no alert). Free option: a heartbeat/cron monitor such as healthchecks.io free ([healthchecks.io](https://healthchecks.io/pricing/), not fetched; confirm) called by the same cron that checks disk and the backup file's age. This also catches "backup stopped".
- Logs: `docker compose logs`, 50 MB per container, no central log. Enough for this size.
- Cert expiry: Caddy renews; UptimeRobot also warns on SSL expiry.

## Release pipeline

| Item | State | What Leon must do by hand |
|---|---|---|
| ghcr.io image | Workflow exists, never published: Actions blocked by the $0 limit | Either allow a small budget, or build on the server (`docker compose build`), or build locally and `docker save`/`load` or push to ghcr.io from the laptop with a token. Free path: build on the server |
| CI | PR gate exists and is lean | Free minutes reset monthly; verify locally when minutes run out |
| Android | Workflow signs release APK+AAB if 4 secrets exist; no key on the laptop; all builds today are debug TEST builds | Create keystore once (`keytool`), back it up in two places, add 4 secrets, set `MZ_API_URL` and `MZ_DEMO=0`, create Play Console account (one-time USD 25, confirm), upload AAB, privacy URL, data-safety form. Change the app id before first upload if wanted (cannot change later) |
| iOS | Workflow only compiles for the simulator, unsigned. macOS minutes cost 10x | Apple Developer Program (USD 99 per year, confirm), certificates, provisioning, upload from a Mac with Xcode or add a signing job later. Until then offer the web app on iPhone (Add to Home Screen) |
| Desktop | Builds unsigned installers on tags (macOS runner at 10x, Windows 2x) | Optional: Windows certificate (paid, roughly USD 100-400 per year) and Apple Developer ID. Unsigned works with warnings; consider shipping web/PWA only at first |
| Web app | Served by the API container from the same image. A Vercel test link (magazin-sandy-three.vercel.app) fronts the laptop tunnel | After go-live, stop the tunnel; point the apps to the real domain |
| Demo flag | Workflow default is `VITE_DEMO = vars.MZ_DEMO or '1'`, so every build is demo-on unless MZ_DEMO=0 is set; Docker image default is 0 | Set repo variable `MZ_DEMO=0` and `MZ_API_URL` before building any client app. On main the demo is not off by default (phase-b changes this) |
| Versions | Android versionCode = run number; the desktop tag gives the version | Tag `v1.x.y` to trigger all three build workflows at once, which uses macOS minutes: dispatch by hand when needed |

## Env vars for production

| Var | Required | Unset today (per README) | Note |
|---|---|---|---|
| JWT_SECRET | yes, server refuses to start without | set on the laptop in a local env file | rotate = everyone signed out. Back it up with the data |
| DOMAIN, ACME_EMAIL | yes (compose) | no domain yet | A/AAAA record, Caddy |
| PUBLIC_URL | derived from DOMAIN | n/a | needed for mail links |
| SMTP_URL, MAIL_FROM | effectively yes (reset, invites, billing mails, alerts) | unset | all three of SMTP_URL, MAIL_FROM, PUBLIC_URL or mail stays off |
| ALERT_EMAIL, OPERATOR_EMAILS | yes for alerts and Platform access | unset | |
| OPERATOR_NAME/ADDRESS/EMAIL/NUI | yes before first paying client (legal pages) | unset | lawyer review |
| OPERATOR_IBAN/BANK/VAT_RATE | yes for billing | unset | |
| SIGNUP | closed (default) | | keep closed |
| BACKUP_KEEP | optional | | 30 |
| FCM_SERVICE_ACCOUNT, APNS_* | optional (push) | unset | not needed to launch |
| VAN_SALES | optional | | off |

All of these already have lines in deploy/.env.example and docker-compose.yml; backend/.env.example lacks SMTP/OPERATOR/BACKUP lines (dev works without them; add comments only).

Mail: free option Brevo, 300 emails per day on the free SMTP relay ([Brevo free SMTP](https://www.brevo.com/en/free-smtp-server/), checked 2026-11-12; one third-party guide says sending waits for account approval, not confirmed). Needs a domain with SPF/DKIM records. Enough for 40 companies (invites, resets, monthly invoices, alerts).

## Go-live checklist, in order

Smallest setup: one Hetzner VM, Docker, Caddy, one Node + SQLite process, no new service.

| # | Step | Hours | Monthly cost |
|---|---|---|---|
| 1 | Domain and DNS (Cloudflare or other registrar), proxy off | 0.5 | about EUR 1 (10-12 per year) |
| 2 | Hetzner VM (CX23 class, Germany), SSH key only, cloud firewall 22/80/443, unattended-upgrades, Docker | 1 | about EUR 6 incl. IPv4, plus about 1 for snapshots (confirm) |
| 3 | Clone repo, `docker compose build` (image path), fill `.env` (JWT, DOMAIN, ACME_EMAIL), `up -d`, check padlock and /health | 1 | 0 |
| 4 | Brevo account, domain SPF/DKIM, set SMTP_URL, MAIL_FROM; test reset and invite mails | 1 | 0 |
| 5 | OPERATOR_* and bank details, operator login, `ALERT_EMAIL`; send a test error | 0.5 | 0 |
| 6 | UptimeRobot on /api/health (keyword) | 0.25 | 0 |
| 7 | Off-site backup cron (rclone to R2/B2, encrypted, retention 30) plus healthchecks.io heartbeat that also checks backup age and disk | 2 | 0 (free tiers; confirm) |
| 8 | Restore drill: restore latest backup on laptop or second VM, run db-check; fix DEPLOY.md restore steps (delete -wal/-shm, chown) | 1.5 | 0 |
| 9 | Merge phase-b (backup before upgrade, flood protection, alert cap, demo off by default, data export, 30-day delete) after Leon's review; make /health run `SELECT 1` | 2-4 (review and merge, not build) | 0 |
| 10 | Lawyer read of privacy and terms | external, 2-4 | one-off fee, Leon's choice |
| 11 | Create first owner, import catalog, smoke test with golden path | 1 | 0 |
| 12 | Set repo variables `MZ_API_URL`, `MZ_DEMO=0`; stop the tunnel and Vercel test link or repoint it | 0.25 | 0 |
| 13 | Android release key, 4 secrets, tag, Play Console account, upload | 3-4 | one-off USD 25 |
| 14 | iOS: use web app (PWA) at first; Apple Developer account and signing later | 0 now; 6-10 later | USD 99 per year (about 8 per month) when started |
| 15 | Desktop: ship unsigned or skip; signing later | 0 now | 0 now |

Totals: steps 1-12 about 12-15 hours; recurring about EUR 7-9 per month before any store account. Android store adds about 4 hours and a USD 25 one-off. iOS adds the Apple fee.

Order rationale: backups and restore proof (7, 8) before the first client's real data; merge phase-b (9) before real clients or at least before the first update; store apps last.

## Deployment and monitoring (proposals only)

- Keep one server for 1-40 companies; resize when CPU stays above 60 percent. Plan an update routine: `docker compose exec app npm run backup`, then `git pull && docker compose build && docker compose up -d`, then `db-check`.
- Do not run migrations on a live DB without the backup. Until phase-b is merged, the manual backup is mandatory.
- Single machine means a hardware failure costs hours of downtime: accept for now and write the rebuild runbook (step 8 proves it, expect about 1 hour).
- Keep `.env` and the JWT secret in a password manager; they are not in the backup.

## Sources

- [Hetzner price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/), checked 2026-11-12
- [Hetzner Cloud pricing 2026 (bitdoze)](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/), checked 2026-11-12
- [Brevo free SMTP](https://www.brevo.com/en/free-smtp-server/), checked 2026-11-12
- Not fetched, confirm before relying on them: Cloudflare R2 and Backblaze B2 free tiers, healthchecks.io and UptimeRobot free limits, Google Play and Apple developer fees, code-signing prices.

## Decisions needed

1. **Image delivery.** Options: (a) build on the server from a git checkout, (b) a small Actions budget so ghcr.io publishes, (c) push the image from the laptop. Recommend (a): free, no moving parts at 1-40 clients. Revisit if you want one-command updates.
2. **Off-site backup target.** Options: Cloudflare R2 or Backblaze B2 free tier, or Hetzner Storage Box (about EUR 3-4 per month, not checked). Recommend a free tier at the start.
3. **Merge phase-b before launch?** It fixes the flood, alert cap, backup before migrate and demo default. Recommend yes, after review, because those are launch risks.
4. **iOS and desktop timing.** Recommend web app on iPhone and desktop unsigned/skipped until the first clients ask; Apple's fee is a decision for Leon.
5. **Lawyer review cost** before the first paying client (required by DEPLOY.md).

## Assumptions

- The laptop plus tunnel is the only live server today (per README); no production server exists.
- The phase-b contents are as the README describes; I could not diff them.
- Prices are ex VAT where the source says so. Prices of Play, Apple, certificates, R2/B2 are from memory and flagged to confirm.
- The restore problem (root-owned copy, stale WAL files) is from reading the steps and how Docker cp behaves; not tested because Docker is denied in this run.

## Handoff

- Orchestrator: fix in docs/DEPLOY.md later (image path first, restore steps, operator login order, pre-update backup, startup warning if SMTP/OPERATOR_* unset). Code fixes for a later /team run: /health with `SELECT 1`, integrity check of each backup, backup before migrate if phase-b is not merged.
- Keys Leon must add: SMTP, OPERATOR_*, ALERT_EMAIL, Android keystore secrets, repo variables MZ_API_URL and MZ_DEMO=0. No code needs them in development.
