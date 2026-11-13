# Magazin — working guide for agents and engineers

Magazin is a B2B ordering and distribution app for drinks and food
distributors in Kosovo. An **Owner** runs the business. **Staff** (General
Manager, Finance, Warehouse, Driver) each own one step of the order pipeline:
`pending → approved → picking → delivery → delivered`. **Shops** order from
their own portal. It is one React app (web, PWA, Android/iOS through
Capacitor, desktop through Electron) on one Fastify + SQLite server.

## Save tokens: skills and lookups

Don't read big files whole (`src/i18n-sq.ts` is ~100 KB, `app.tsx` ~57 KB,
`api.ts` ~40 KB). `node scripts/mz.mjs` finds endpoints, client methods,
tables, permissions, error codes and Albanian texts and prints `file:line`;
Read only that range. Project skills in `.claude/skills/`:

| Skill | Use it for |
|---|---|
| `magazin-navigate` | finding code; which files never to read whole |
| `magazin-domain` | roles, pipeline, stock, money, invoices in one page |
| `magazin-endpoint` | a new or changed API endpoint, end to end |
| `magazin-screen` | a screen, dialog or visible text (Albanian without opening `i18n-sq.ts`) |
| `magazin-schema` | a new column or table |
| `magazin-fiscal` | invoices, credit notes, the sealed register, ATK receipts, VAT books |
| `magazin-run` | start the app with demo data; screenshot any screen as any role (`e2e/shot.mjs`) |
| `magazin-verify` | narrow tests first, then the CI gate; reading failures |
| `magazin-review` | reviewing a diff against the bugs this repo has actually had |
| `magazin-ship` | commit message, PR body (Why / What / Verification), stacked PRs, CI and reviews |
| `team` | `/team <task>`: a task end to end by the agent team, in a sandboxed session (see [Agent team](#agent-team)) |
| `decide` | inside a `/team` run: make and log a decision nobody is there to take |
| `commit` | after a `/team` run: review it, rebuild `node_modules`, apply its commit plan |

Cloud sessions run `.claude/hooks/session-start.sh` first: it installs Node 24
(if needed) and both `node_modules`, so tests run without setup.

## Read first

| You want to… | Read |
|---|---|
| understand how it is built, the data model, the invariants | [`ARCHITECTURE.md`](ARCHITECTURE.md) |
| see what each screen does, per role | [`docs/APP-GUIDE.md`](docs/APP-GUIDE.md) |
| find a frontend file | [`src/README.md`](src/README.md) |
| find a backend file or endpoint | [`backend/README.md`](backend/README.md) |
| write or run tests | [`docs/TESTING.md`](docs/TESTING.md) |
| deploy / phones / desktop | [`docs/DEPLOY.md`](docs/DEPLOY.md), [`docs/MOBILE.md`](docs/MOBILE.md), [`docs/DESKTOP.md`](docs/DESKTOP.md) |
| Kosovo tax invoices, credit notes, ATK fiscal receipts | [`docs/FISCAL.md`](docs/FISCAL.md) |
| run it locally | [`README.md`](README.md) |
| run a task with the agent team (`/team`), and why each guard exists | [`docs/TEAM.md`](docs/TEAM.md) |

## Repo map

```
src/                 React app (TypeScript). src/README.md lists every file.
  api.ts             the only place that talks HTTP; adapters to app shapes
  i18n.ts, i18n-sq.ts  English → Albanian
  prototype/         app shell, state, helpers (format, live sync, offline outbox, order parsing…)
  prototype/screens/ one file per screen or dialog
  styles/            plain CSS, loaded in the order listed in main.tsx
backend/src/         Fastify API. backend/README.md lists every file and endpoint.
  routes/            one file per area (orders, products, businesses, invoices, standing…)
  schema.sql, db.ts  tables + migrations (ADDED_COLUMNS)
backend/test/        API tests (vitest, in-process, own SQLite file)
e2e/                 browser checks against a running app (Playwright)
desktop/             Electron wrapper     android/, ios/  Capacitor projects
deploy/, Dockerfile  production: one container + Caddy
docs/                guides; docs/screenshots/ for APP-GUIDE
scripts/             mz.mjs (lookups), i18n-check.mjs, docs-check.mjs, build helpers
.claude/skills/      project skills for agents (see above), plus team, decide, commit
.claude/agents/      the twelve /team specialists; hooks/, scripts/, tests/ guard the runs
docs/features/       one folder per /team task: requirements, designs, decisions, commit plan
```

## Commands

```sh
# run (two terminals)
cd backend && npm run dev            # API  http://localhost:3001
npm run dev                          # app  http://localhost:5173 (proxies /api)

# demo data: the Kosovo workspace, every login uses Dardania-2026
cd backend && npm run demo:kosovo    # owner pronari@dardania-demo.com, staff menaxheri@ financa@ magazina@ shoferi@, shops liria@ …

# check (what CI runs)
npm run lint && npm run typecheck
npm test                             # app: vitest (logic + screens, jsdom)
npm run test:coverage                # same, fails under the coverage thresholds
cd backend && npm test               # API: vitest
cd backend && npm run test:coverage
node scripts/i18n-check.mjs          # every t() text has Albanian
node scripts/docs-check.mjs          # file headers, README maps, Markdown links
npm run build

# the same gate in three commands, both packages (what /team and its commit skill run)
npm run lint:all                     # eslint + i18n-check + docs-check
npm run typecheck:all                # app + API
npm run test:all                     # app + API, with coverage
npm run test:guards                  # the /team guards, after changing anything they use
npm run team                         # start a /team session (dev servers stopped, clean tree)

# browser checks (app running, demo data loaded)
cd e2e && WEB_URL=http://localhost:5173 node responsive-audit.mjs   # every screen × 5 sizes
cd e2e && npm run flow               # the whole app from an empty database, every role (own servers, ~15 min; flow:webkit for Safari, flow:coverage measures lines run)
```

## Rules

These are not style preferences: breaking them causes real bugs. Each has
caught one before.

**Server**
- Every query on business data filters by `req.auth.workspaceId`. Shop logins
  (`memberType === 'client_user'`) also filter by `req.auth.businessId`. Another
  tenant's id answers **404**.
- Guard every route with `requirePerm('<id>')`. The permission ids and grants
  are in `backend/src/permissions.ts`.
- Writes that touch more than one row go inside `tx(() => …)`.
  - A change to stock (`on_hand`, `reserved`) also writes an `inventory_movements` row.
  - A change to an order also writes `orderEvent(...)`.
- Throw `badRequest` / `notFound` / `conflict(CODE)` / `unprocessable(CODE)` from
  `util.ts`. The app branches on `error.code`, so keep codes stable.
- New column: add it to `schema.sql` **and** to `ADDED_COLUMNS` in `db.ts`.
- Never edit or delete an issued invoice. Issue a credit note through
  `fiscal-docs.ts` instead; the register will report any change.
- Node runs the `.ts` files directly. Imports keep their `.ts` extension, and
  only erasable TypeScript is allowed (no `enum` or `namespace`).

**App**
- All visible text goes through `t("English text")` (`src/i18n.ts`). Counts use
  `tn(n, "1 order", "{n} orders")`.
- Add the Albanian to `src/i18n-sq.ts`, keyed by the same English. Then run
  `node scripts/i18n-check.mjs`, which must print 0 missing.
- Never name a local variable `t`: it hides the translator, and lint fails.
- Money, dates and search always use `format.ts`:
  - money: `eur()` / `eur0()`; never build "€" by hand
  - dates and times: `fmtDate`, `dayLabel`, `hm`
  - search boxes: `matches()`, which ignores accents ("uje" finds "Ujë")
- Price inputs use `DecimalInput` (`screens/shared.tsx`), which accepts "16,80".
- Only `src/api.ts` calls `fetch`. After a write, call `mzApp.current?.reload()`
  so every screen sees the change.
- A new screen loads lazily (`lazyScreen` from `prototype/lazy.ts`) inside a
  `<React.Suspense>`.
- Touch targets must be at least 40 px on touch screens. Use existing classes
  (`.btn`, `.fchip`, `.seg`), which are already sized.
- Defaults are Kosovo (VAT 18/8/0, NUI, EUR, `Europe/Belgrade`). Keep the
  Spanish test fixture (`backend/test/fixture.ts`) working; it is what the API
  tests use.

## Definition of done

1. Tests cover the change.
   - API behavior: `backend/test/<area>.test.ts`, including a refusal for the
     wrong role or tenant.
   - App logic: `<module>.test.ts` beside it.
   - A screen or flow: `screens/*.test.tsx`.
   - [`docs/TESTING.md`](docs/TESTING.md) says which kind fits.
2. Lint, typecheck, both test suites (with coverage), `i18n-check`,
   `docs-check` and the build all pass.
3. Layout changes: `e2e/responsive-audit.mjs` reports 0 problems.
4. Docs are updated in the same change:
   - behavior → [`docs/APP-GUIDE.md`](docs/APP-GUIDE.md)
   - structure, tables or invariants → [`ARCHITECTURE.md`](ARCHITECTURE.md)
   - new file → its one-line entry in `src/README.md` or `backend/README.md`
   - every file starts with a `// <file> — what it is` header; keep it true
   - `docs-check` enforces the headers, the README entries and working links

## Git

- Work on a branch, open a PR with Why / What / Verification, and never commit
  to `main` directly.
- Several sessions may share this folder. Check `git branch --show-current`
  before committing, and prefer a worktree (`git worktree add ../magazin-<topic>`).
- PRs may be stacked: merge the oldest base first.

## Agent team

- **Who decides**: Leon makes every product and technical decision. Ask when a
  task depends on an undecided one, except inside a `/team` run, which decides
  with the `decide` skill and logs each decision in
  `docs/features/<task>/decisions.md` for Leon's review.
- **Specialists**: twelve subagents in `.claude/agents/` research, define,
  design and review. Each writes only its own file under
  `docs/features/<task>/`, and its shell is read-only (hooks enforce both); the
  main session writes all code and tests. Call one directly with
  `@agent-<name>`.
- **`/team <task>`** runs a task on its own, the agents in dependency order
  (`.claude/skills/team/SKILL.md`). Start the session from a terminal with
  `npm run team` (`sh .claude/scripts/team.sh` does the same):
  `.claude/autonomous.json` adds a sandbox, deny rules and hooks that keep it
  inside the repo. Runs can't change the root `package.json`, so the script
  stays the one you reviewed.
  [`docs/TEAM.md`](docs/TEAM.md) explains how it works.
- **Commits**: every run works on the one `autonomous` branch and commits
  nothing; each plans its commits in `docs/features/<task>/commits.md`. When
  Leon says commit, the `commit` skill first runs `.claude/scripts/after-run.ts`
  (review the changes, then rebuild every `node_modules`) and then applies the
  plan. The branch reaches `main` through a PR, like any other change.
- **Routine**: runs work in this folder (`~/Desktop/magazin`), so no other
  session may work here during a run. `npm run team` refuses to
  start while dev servers run or an untracked `.env` file holds real keys
  (`.claude/scripts/preflight.ts`); it then switches to `autonomous` and merges
  your local `main` into it from a clean tree
  (`.claude/scripts/sync-autonomous.ts`). Nothing from a run's work runs before
  `after-run.ts`.
- **Keys**: an outside service's key is left empty in `backend/.env.example`,
  the code runs without it in development, and the task's README lists it for
  Leon.
- **Guards**: after changing anything in `.claude/hooks/`, `.claude/scripts/`,
  `.claude/team.config.ts` or `.claude/autonomous.json`, run
  `npm run test:guards`.

## Gotchas

- `npm run demo:kosovo` signs up a workspace. On a server with sign-up closed,
  run it as `SIGNUP=open npm run demo:kosovo` (this affects that command only).
- The dev proxy strips `/api` (`vite.config.js`). The server accepts both
  `/api/x` and `/x`.
- Order `id` in the app is the **code** (`ORD-30157`); use `apiId` for API calls.
- The app's offline demo (`src/prototype/data.tsx`) is the Kosovo demo workspace
  (Dardania Pije: the same staff, shops and products as `demo:kosovo`), with orders
  dated back from today. The product tour falls back to it when the API can't be
  reached, and the screen smoke test uses it. The API tests use the Spanish fixture.
- `tsconfig.strict.json` lists files that pass full strict mode. Keep new
  helper modules strict-clean and add them there.
- Coverage thresholds are in `vite.config.js` and `backend/vitest.config.ts`.
  Raise them as tests grow; never lower them to get a change through.
