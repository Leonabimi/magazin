# Putting Magazin in production

This guide gets Magazin running at your own address (for example
`https://app.yourcompany.com`) for real distributors. It covers the server,
the domain, HTTPS, updates, backups and monitoring. It takes about an hour
the first time.

**What runs where.** One small Linux server runs two containers:
- **app**: the web app, the API and the SQLite database.
- **caddy**: HTTPS in front of the app.

The phone and desktop apps connect to the same address.

```
phones / desktop / browsers ──HTTPS──▶ caddy (TLS, HTTP/2+3) ──▶ app :3001 ──▶ /data (database + daily backups)
```

## 1. What to buy

| | Suggestion | Cost |
|---|---|---|
| Server | [Hetzner Cloud](https://www.hetzner.com/cloud) **CX22** (2 vCPU, 4 GB), Ubuntu 24.04, Germany (closest to Kosovo). DigitalOcean or AWS Lightsail work the same. | ≈ €4–6 / month |
| Server backups | Turn on Hetzner **Backups** when you create the server: daily snapshots of the whole machine. | +20% |
| Domain | Any registrar. [Cloudflare Registrar](https://www.cloudflare.com/products/registrar/) sells at cost and includes DNS. | ≈ €10 / year |

One CX22 serves dozens of distributors. Move up a size when the CPU graph in
the Hetzner console stays above about 60%.

## 2. Domain and server

1. **Create the server.** Choose Ubuntu 24.04 and add your SSH key; never use password login.
   Under **Firewalls**, allow only TCP 22, 80, 443 and UDP 443.
2. **Point the domain at it.** Create a DNS **A record** `app` → the server's IPv4, and an
   **AAAA record** → its IPv6. With Cloudflare DNS, leave the proxy (orange cloud) **off**, because Caddy
   gets the certificate itself.
3. **Prepare the server** (as root over SSH):
   ```sh
   apt update && apt -y upgrade && apt -y install unattended-upgrades
   curl -fsSL https://get.docker.com | sh
   ```
   `unattended-upgrades` installs Ubuntu security fixes by itself.

## 3. Start Magazin

The server needs only the `deploy/` folder: `docker-compose.yml`, `Caddyfile` and
`.env.example`. The app arrives as a ready-made image that GitHub builds on every
change to `main`.

```sh
mkdir -p /opt/magazin && cd /opt/magazin
# copy deploy/docker-compose.yml, deploy/Caddyfile and deploy/.env.example here (scp, or git clone)
cp .env.example .env && nano .env        # DOMAIN, ACME_EMAIL, JWT_SECRET (openssl rand -base64 48)
```

The image is private, so the server needs read access once. On GitHub, go to **Settings → Developer
settings → Personal access tokens** and create a classic token with only `read:packages`. Then:

```sh
echo <token> | docker login ghcr.io -u <your-github-username> --password-stdin
docker compose up -d
docker compose logs -f        # Caddy reports the certificate; Ctrl+C to leave
```

Open `https://app.yourcompany.com`. You should see the sign-in screen, with a padlock.

To build on the server instead of using the GitHub image, run `docker compose build`
in a checkout of the repository.

## 4. Set up a distributor

Sign-up is **closed** in production, so strangers can't create workspaces. You create each
distributor:

```sh
docker compose exec app npm run create-owner -- owner@distributor.com "Owner Name" "Distributor sh.p.k."
```

The command prints a temporary password. The owner signs in, changes it, and then:

1. **Workspace settings:** company name, NUI, address (routes start there), IBAN.
2. **Products → Import** the catalog from Excel/CSV.
3. **Businesses:** add the shops, then **Portal logins** for each shop.
4. **Team:** invite the manager, finance, warehouse and drivers.

**Your company and the legal pages:** set `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL`
(questions and data requests) and `OPERATOR_NUI` in `.env`. They appear in the Privacy Policy and
the Terms of Service at `https://app.yourcompany.com/privacy` and `/terms` (Albanian, then English;
`?lang=en` puts English first). Give the privacy address to Google Play and the App Store. Each
owner accepts both once in the app, and again when `LEGAL_VERSION` changes. The texts follow
Kosovo Law No. 06/L-082 on personal data and assume the server is in the EU (Hetzner, Germany).
**Have a lawyer read them before the first paying client.**

**Billing your clients.** Set `OPERATOR_EMAILS` (your login), `OPERATOR_IBAN`, `OPERATOR_BANK`
and, if your company charges VAT, `OPERATOR_VAT_RATE` (18). Then sign in, open **Platform →
Clients**, and for each company press **Plan**: the monthly price (VAT included) and the end of the
free trial. A week before the paid period ends, the app issues the next month's invoice and emails
it to the owner, who also sees it in **Workspace settings → Subscription**. When the bank transfer
arrives, press **Mark paid**. Unpaid 14 days after its due date, the company becomes read-only (it
sees everything and can download it, but can't make orders or changes) until you mark it paid. A
company without a price is free and never invoiced.

**Email (recommended):** set `SMTP_URL` and `MAIL_FROM` in `.env` (any SMTP account, e.g. a free
[Brevo](https://www.brevo.com) account: `SMTP_URL=smtps://<login>:<SMTP key>@smtp-relay.brevo.com:465`,
`MAIL_FROM=Magazin <no-reply@yourcompany.com>` on a domain you verified there), then
`docker compose up -d`. Then:
- **Forgot password?** on the sign-in screen emails a link that works for 30 minutes, for everyone, the owner included.
- **Team** and **Portal logins** email new people an invite link (7 days) to set their own password,
  instead of showing you a temporary password. **Send invite again** makes a new link.

Without email, the owner resets staff and shop passwords in the app (**Reset password** shows a
temporary one), and an owner who forgets theirs needs:
`docker compose exec app npm run reset-password -- owner@distributor.com`.

**Demo data for testers:** `docker compose exec -e SIGNUP=open app npm run demo:kosovo` adds the Kosovo
demo workspace (`SIGNUP=open` applies to that command only; the server stays closed). All of its logins use one published password, so run it on a separate test server, not on
the server real distributors use.

## 5. Phone and desktop apps

In GitHub, go to **Settings → Secrets and variables → Actions → Variables** and set:
- `MZ_API_URL` = `https://app.yourcompany.com/api`
- `MZ_DEMO`: leave it unset for your clients' apps (`1` builds a demo app with the one-click demo accounts)

From then on, the Android app built by GitHub opens straight on your server, with no address to type.
The desktop apps ask for the address once. The apps only talk to `https://` servers, which Caddy
provides. Store releases, and the Android release key you create once and must never lose:
`docs/MOBILE.md`.

## 6. Updates

Merging to `main` runs the tests and publishes a new image. On the server:

```sh
cd /opt/magazin && docker compose pull && docker compose up -d
```

The update restarts the app in a few seconds. Sessions and data stay; database changes apply by
themselves on start. Before an update changes the database, the app first copies it whole to
`/data/backups/pre-upgrade-<date and time>.db`, so an update gone wrong can be undone with the
restore below. To pin a version, tag a release (`v1.2.0`) and set
`MAGAZIN_IMAGE=ghcr.io/leonabimi/magazin:1.2.0` in `.env`.

## 7. Backups

- **Every day** the app writes a consistent copy of the database to `/data/backups`, keeping
  `BACKUP_KEEP` (30) copies. These are on the same server. A backup that fails is emailed to
  `ALERT_EMAIL` like any other error.
- **Off the server:** Hetzner Backups (step 1) snapshot the whole machine daily. Also pull a copy now and
  then:
  ```sh
  docker compose cp app:/data/backups ./backups-$(date +%F)
  ```
- **Restore:** stop the app, copy a backup over `/data/magazin.db`, and start it again:
  ```sh
  docker compose stop app
  docker compose cp ./magazin-2026-10-08.db app:/data/magazin.db
  docker compose start app
  ```

## 8. Monitoring

- **Uptime:** a free [UptimeRobot](https://uptimerobot.com) check on `https://app.yourcompany.com/api/health`
  every 5 minutes, emailing you when it fails.
- **Errors:** set `ALERT_EMAIL` (your address) and `OPERATOR_EMAILS` (the logins that run this
  server) in `.env`. Create that login on the server with `docker compose exec app npm run
  create-owner -- you@yourcompany.com "Your Name" "Your company"`: sign-up and invites refuse
  operator emails, so nobody can take yours first; email must be set up (§4). Crashes on the server
  and in every app (web, phones, desktop) are kept in one list: sign in and open **Platform →
  Errors**. You get an email at most once an hour per error, with where it happened, which company
  and the technical details. **Mark fixed** hides one until it happens again; errors not seen for
  90 days are deleted. Nothing goes to an outside company.
- **Logs:** `docker compose logs --since 1h app`. They are kept to about 50 MB per container.
- **Server load:** the Hetzner console graphs CPU, disk and traffic.
- **Data check:** `docker compose exec app node src/db-check.ts` reads the database and
  reports anything that doesn't add up (stock against its movements and open orders,
  balances against open invoices, payments, shop credit, rows crossing workspaces, the
  fiscal register). It changes nothing; run it after an update or when a number looks wrong.

## 9. Security in place

| Area | What is done |
|---|---|
| Transport | HTTPS only (HTTP redirects), HSTS for a year, TLS 1.2/1.3, certificates renewed automatically |
| Browser | Strict Content-Security-Policy, `nosniff`, no framing (`frame-ancestors 'none'`), `strict-origin-when-cross-origin` referrers |
| Accounts | Argon2id password hashing, login rate limit and lockout (by the client's real IP: `TRUST_PROXY=1` believes only the address Caddy adds), sessions end on password change, closed sign-up |
| Data | Every query is scoped to the signed-in workspace (tested in `backend/test/tenancy.test.ts`); shops see only their own business; Warehouse and Drivers see no purchase prices or shops' money (`staff-scope.test.ts`); attacks tried as real logins stay refused (`security.test.ts`); `db-check.ts` verifies the stored numbers |
| Server | The app container runs as a non-root user; only ports 22/80/443 open; Ubuntu security updates install automatically |
| Code | CI runs the tests and fails on known high-severity vulnerabilities (`npm audit`); Dependabot opens weekly update PRs |
| Apps | Every build carries a Content-Security-Policy (no inline or foreign scripts). Phone and desktop apps accept plain http only for a server on the local network. Android release builds are signed, not debuggable, refuse plain http and keep the sign-in out of backups. The desktop app runs with Electron's fuses set (`docs/DESKTOP.md`) |

## 10. Performance

- Responses are compressed (zstd/gzip) and served over HTTP/2 and HTTP/3.
- Hashed app files are cached for a year, so returning visitors download almost nothing.
- The first download on a phone is about 155 kB gzip; screens load when first opened.
- Order lists sync incrementally: only changes since the last sync.
- SQLite in WAL mode handles many readers and one writer comfortably for this workload. When one
  server holds hundreds of busy distributors, plan a move to PostgreSQL.

## Test link on Vercel (before a server)

For letting other people try Magazin before the production server exists:
Vercel serves the web app, and its `/api` is forwarded to a Magazin server.
Vercel can't run the API itself: its functions have no disk that persists,
so the SQLite database would be lost.

For now that server is a computer running Docker, reached through a
Cloudflare quick tunnel:

```sh
docker build -t magazin:friends .
# a JWT secret, kept out of the repo
mkdir -p ~/.config/magazin && printf 'JWT_SECRET=%s\nTRUST_PROXY=1\n' "$(openssl rand -base64 48 | tr -d '\n')" > ~/.config/magazin/friends.env
docker volume create magazin-friends
# the Kosovo demo; sign-up is opened for this one run only
docker run --rm --env-file ~/.config/magazin/friends.env -e SIGNUP=open -v magazin-friends:/data magazin:friends node src/demo-kosovo.ts
docker run -d --name magazin-friends --restart unless-stopped --env-file ~/.config/magazin/friends.env \
  -p 127.0.0.1:3002:3001 -v magazin-friends:/data magazin:friends
docker run -d --name magazin-tunnel --restart unless-stopped --network host \
  cloudflare/cloudflared:2025.8.1 tunnel --no-autoupdate --url http://127.0.0.1:3002
docker logs magazin-tunnel 2>&1 | grep -o 'https://.*trycloudflare.com'   # the tunnel address
```

Then publish (once: `vercel login`):

```sh
BACKEND=https://<tunnel address> node scripts/deploy-vercel.mjs
```

The Vercel address stays the same. A quick tunnel gets a **new address every
time it restarts** (for example after a reboot), so run the last command again
with the new one. When the production server is up, deploy once with
`BACKEND=https://app.yourcompany.com` and stop the tunnel.
