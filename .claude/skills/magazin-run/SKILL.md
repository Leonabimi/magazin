---
name: magazin-run
description: Start Magazin locally (API + app + Kosovo demo data), sign in as any role, and screenshot a screen at phone/tablet/laptop size with one command — to see a UI change working, reproduce a bug, or check a layout. Use when asked to run, start, try, show or screenshot the app.
---

# Running Magazin and looking at a screen

## Start (each server in the background, then wait for it)

```sh
node -v                                    # API needs ≥ 24 (cloud: the session hook puts ~/.cache/node24 on PATH)
cd backend && node src/server.ts           # API on :3001  (run_in_background)
cd backend && npm run demo:kosovo          # once; safe to re-run ("already here")
npx vite --port 5173 --strictPort          # app on :5173, from the repo root (run_in_background)
curl -s -o /dev/null -w "%{http_code}\n" localhost:5173   # 200 when ready
```

- The dev database is `backend/data/magazin.db`; tests use their own file, so
  running the API and the tests at the same time is fine.
- A server with sign-up closed: `SIGNUP=open npm run demo:kosovo`.
- Start fresh: stop the API, delete `backend/data/magazin.db*`, start again, re-run the demo.

## Logins (Kosovo demo, password `Dardania-2026`)

| Role | Portal | Email |
|---|---|---|
| owner | Owner | `pronari@dardania-demo.com` |
| manager / finance / warehouse / driver | Staff | `menaxheri@` / `financa@` / `magazina@` / `shoferi@` (+ `shoferi2@`) |
| shop | Client | `liria@dardania-demo.com` (also `diamond@`, `ylli@`, `besa@`, `lisi@` …) |

## Screenshot one screen (`e2e/shot.mjs`)

```sh
cd e2e && npm install --no-audit --no-fund   # once
node shot.mjs owner Invoices                 # laptop 1280×720
node shot.mjs driver "My cash" phone         # phone-small, phone, tablet, laptop, desktop
node shot.mjs client                         # the screen after sign-in
APP_LANG=sq node shot.mjs finance "Driver cash"   # Albanian UI; give the English label
FULL=1 node shot.mjs manager Orders tablet   # whole page
```

It prints the role's nav labels, the file in `e2e/report/shots/` (not committed),
and any JS errors / failed API calls. Then Read the PNG to look at it.
A label that isn't there fails with the list of labels that are — staff roles
have their own tabs (finance: `Receivables`, `Driver cash`…), not the Owner's.

Screens deeper than the nav (a dialog, an order's tab): write a few lines of
Playwright starting from `shot.mjs`'s sign-in, or test it as a screen test
(`magazin-screen`).

## Whole layout audit

```sh
cd e2e && ONLY=phone,tablet ROLES=owner WEB_URL=http://localhost:5173 node responsive-audit.mjs
```

In the cloud container map tiles and Google fonts can't load
(`ERR_TUNNEL_CONNECTION_FAILED`): ignore those console lines; sideways scroll
and small tap targets are what count.

## Stop

```sh
fuser -k 3001/tcp 5173/tcp     # or: kill $(lsof -t -i:3001 -i:5173)
```

Don't use `pkill -f vite`: it also matches the agent's own shell when that
command line contains the word, and kills the tool call.
