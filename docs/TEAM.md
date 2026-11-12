# Agent team and `/team`

Twelve specialist subagents live in `.claude/agents/`: product researcher, commercial strategist, research verifier, product manager, UI/UX designer, database architect, backend architect, security engineer, performance engineer, code reviewer, QA engineer and DevOps engineer. They research, design and review, and each writes only its own file in `docs/features/<task>/` (the `docs-only` hook blocks every other write). Their shell is read-only, plus the few commands their role needs (the `specialist-bash` hook). The main session, the orchestrator, writes all code. Call one agent directly with `@agent-<name>`, or let `/team` run them in order.

## Running a task

`/team <task>` runs a task from start to finish without asking anything:

1. Start an autonomous session from a terminal with `npm run team` (or `sh .claude/scripts/team.sh`), then type `/team <task>`. Its playbook is `.claude/skills/team/SKILL.md`.
2. The run switches to the `autonomous` branch — every run shares that one branch, with no per-task branch — and creates the task folder, picks a route (which agents, in which order), and starts the agents as their inputs become ready.
3. Every choice that would have gone to you goes through the `decide` skill. It checks earlier decisions and hard limits, picks by fixed rules, and logs each decision, with how to undo it, in `decisions.md`.
4. It builds test-first, has the code reviewed, tested in a browser and fixed (at most two rounds), and writes `commits.md`, the planned commits. It never commits, pushes or merges.
5. You review the task's `README.md` (decisions marked ⚠ first, keys to add, anything blocked), and mark each decision you accept `Review: approved` (only approved decisions bind later runs), then say "commit": the `commit` skill runs `.claude/scripts/commit-plan.ts`, which checks the plan against `git status` and makes every planned commit. Run it again after fixing a failed commit; it skips the ones already made.

If a run stops (the usage limit, say), `/team <task>` resumes from the task's `README.md`. After adding or renaming an agent file, restart Claude Code if the agent doesn't show up.

## The routine around a run

Runs work in your own working copy, so a run could leave something that later runs **outside** the sandbox with your full access: a changed package script, a file inside `node_modules` (which git doesn't track), or code your own dev server reloads. A routine closes that, and the tools enforce most of it:

- **Before:** `sh .claude/scripts/team.sh` first removes every `node_modules`, relative and in-repo folder from `PATH`, since the hooks find `bun`, `node`, `git` and `docker` through it and a run could plant one there. It then runs `.claude/scripts/preflight.ts`, which refuses to start while a dev server is running (the ports in `.claude/team.config.ts`), while an untracked `.env` file holds a real key (a key-like setting that is filled in and differs from the example file) or a password inside a URL, or while an untracked key file sits in the repo. Files git tracks are skipped: they are in the repo already. Then `.claude/scripts/sync-autonomous.ts` switches to the `autonomous` branch and merges the latest `main` into it, so a run starts current. It does this only from a clean tree (a dirty tree means a resume, so it's left alone), and a merge conflict is left for you to resolve while the run continues without it. If the team setup isn't on that branch yet, it stops: merge it into `main` first. The run can't do this itself: its sandbox denies writes to `.git/objects` and `.git/refs`, so it can't create a commit or move a branch.
- **During:** the run starts its own app servers and never uses yours. Don't start one until you've done the after-run steps.
- **After, before running anything from the branch:** `node .claude/scripts/after-run.ts` lists every changed file, the risky ones first, each `package.json` shown in full (new files included) with any `trustedDependencies` change flagged, and any ignored file the run wrote (a `.env` is printed in full). Then `… after-run.ts --reinstall` deletes every `node_modules` (the root's and those of `backend/`, `e2e/` and `desktop/`) and reinstalls each one that existed from its own lockfile, without running any install script (a run can edit a `package.json` script, and it would otherwise run outside the sandbox). Saying "commit" does both, asking you between them, because committing runs your git hooks from `node_modules`. It then re-runs the checks itself, since the run's own report isn't proof, and commits only if they pass.

## What keeps a run inside the repo

`npm run team` runs `.claude/scripts/team.sh`, which starts Claude Code with `.claude/autonomous.json` in auto mode. Normal sessions don't use that file. The kit ships without a package script, because `npm run` puts `node_modules/.bin` first on `PATH` and a run could plant a program there or edit the script. Magazin has one anyway, made safe three ways: the script calls `/bin/sh` by its full path (npm 11 starts scripts with `/bin/sh` too), runs can't write the root `package.json` (so no changed `team` script and no `preteam`) or `.npmrc`, and `team.sh` cleans `PATH` before it runs anything. `npm run test:guards` checks the first two. `sh .claude/scripts/team.sh` still works the same.

- **The sandbox**: shell commands write only inside the repo and the temp folder, can't read the rest of your home folder (apart from your git config, the tool caches and the design folder listed in `allowRead`; the repo itself is listed by its full path, so update `allowRead` and `denyWrite` if you move it), and reach only the listed domains. Magazin uses no Docker in development, so runs deny every `docker` command.
- **Deny rules**: no questions to you; no `git commit`, `push`, `merge`, `reset`, `stash` or `gh`; no destructive scripts (database resets, deploys, releases, publishing); no Docker at all; no writes through Notion or other connected tools; no LSP, and no Playwright code runner or file upload (both reach past the browser).
- **`stay-in-repo.ts`** keeps the file tools inside the repo. The exceptions are Claude Code's own files for this project (memory and saved tool results, read-only), the session's temp folder, and read-only access to the design folder. Symlinks are resolved first, so a link can't lead outside.
- **Guarded paths**: the run can't change anything that runs or steers sessions later, outside the sandbox, through the file tools or the shell: every `.claude/` and `.agents/` folder, every `CLAUDE.md`, `.mcp.json`, `.git/`, git-hook tools and their config (lefthook, husky including `.huskyrc` and `husky.config.*`, lint-staged, commitlint, pre-commit), any read-only folder listed in `.claude/team.config.ts` (an in-repo spec), package-manager config (`bunfig.toml`, `.npmrc`, `.yarnrc*`, `.pnpmfile.*`), `.envrc`, mise config, `.gitmodules`, `.vscode/` and `.idea/`. Claude's memory and plans folders are read-only too, and its old session transcripts unreadable.
- **Hooks run outside the sandbox**, so every hook command first changes into `.claude/hooks` and runs `node`, and nothing it runs comes from `node_modules`. Node, unlike Bun, loads no `.env` file by itself, so a `.env` the run wrote can't run anything through a hook. A hook that crashes or can't start blocks the call (`|| exit 2`), since Claude Code only blocks on exit code 2.
- **`docker-guard.ts`** checks every Docker command, since Docker runs outside the sandbox. In Magazin's runs the deny rules already refuse every `docker` command, so this guard is the second line. Everything is an allowlist, so a Docker feature it doesn't know is refused:
  - one plain `docker compose <subcommand>` per call, with no `;`, `&&`, pipes, redirects or `$( )`. Only listed subcommands, each with its own listed flags written separately (`-d -V`, not `-dV`), so no flag can pick another project, Compose file or env file;
  - the Compose setup, read twice (as written and resolved): the project name from `.claude/team.config.ts` written out; only listed service, build, network and volume keys, which leaves out `privileged`, capabilities, devices and host namespaces; bind mounts, build contexts, env files and secret files inside the repo, written without variables and not covering a guarded path; only this project's own bridge networks and local volumes. Ports must be published on `127.0.0.1`, and bind mounts must be read-only (data goes in named volumes).
- **`git-guard.ts`** lets the orchestrator's shell only read with git: a bare `git <read>`, with no option before the subcommand, no env assignment before git, no pager or diff-driver flags, and no git reached through a runner like `sh -c` or `xargs`.
- **Packages and services**: the run may add packages (never upgrading pinned ones), but no services: Magazin is one Node process with SQLite, so a task that needs Redis or a queue is blocked for you to decide. An outside service's key is left empty in `.env.example` and `.env`, the code runs without it in development, and the task's README lists it for you.
- **The commit plan** (`commit-plan.ts check`) lists every file in every commit, refuses `.env`-style and key files and changed `.gitignore` files unless each is named on its own line, and points out deleted tests and files that run later (`package.json`, the lockfile, `tsconfig`, CI, anything outside the code folders in `.claude/team.config.ts`).
- **`npm run test:guards`** (`.claude/tests/guards.ts`) feeds every hook and script the attacks they must stop and checks each is allowed or blocked as it should be. Run it after changing any of them.

Auto mode still pauses and asks after 3 blocked actions in a row or 20 in one session, so the playbook never retries a blocked action.

## What the sandbox changes for the repo's tools

- **Temp folder and proxy**: build tools that filter env vars (Turborepo's strict mode, say) must pass `TMPDIR`, the proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and lowercase forms) and `NODE_USE_ENV_PROXY` through, so tests write temp files where the sandbox allows and Node's `fetch` reaches the allowed domains through the sandbox's proxy.
- **macOS services**: the sandbox blocks them unless `allowMachLookup` lists them. `com.apple.trustd` checks HTTPS certificates (Next.js's font downloader needs it); `com.apple.FSEvents` lets dev servers watch files. `com.apple.SecurityServer` stays blocked on purpose: it is also the keychain.

## Known limits

These were weighed and accepted; know them before relying on the setup:

- **Docker is off, but only by deny rules.** The kit allows Docker services (whose containers have open internet); Magazin's `.claude/autonomous.json` denies every `docker` command instead. Removing that rule brings the risk back.
- **Web tools stay on.** Research and build happen in one run, so a run misled by a hostile web page could send code out through an allowed domain or a web tool.
- **The routine is yours to follow.** Starting a dev server during a run, running any package script other than `npm run team` before `after-run.ts --reinstall`, or running the reviewed install scripts afterwards, isn't technically prevented.
- **Runs can't add app packages.** The root `package.json` is read-only to them (it holds `npm run team`), so a task that needs a new package for the app is logged as blocked for you; API packages (`backend/package.json`) are fine.
- **Specialists can write their own file in any task folder**, not only the current task's: every run shares the `autonomous` branch, so the hook can't tell the tasks apart.
- **MCP servers started with `npx …@latest`** (Playwright's plugin, for one) run whatever version is current at session start.

## What's specific to Magazin

The hooks, scripts and guard tests are the agent-team kit's, with these changes for this repo:

- **Separate packages**: the root, `backend/`, `e2e/` and `desktop/` each have their own lockfile, so `PACKAGE_DIRS` in `.claude/team.config.ts` makes the pre-flight check their `.env` files too, and makes `after-run.ts --reinstall` rebuild each `node_modules` that existed.
- **No Docker, no SQL shell**: development runs without Docker, so runs deny every `docker` command, and the database and performance roles have no query command (better-sqlite3 has no read-only shell to give them). They work from `backend/src/schema.sql` and the code.
- **Lookups**: every specialist with a shell may run the read-only `node scripts/mz.mjs` lookups (`routes`, `table`, `perm`, `i18n`, …) instead of reading big files whole; `i18n-add`, which writes, stays blocked.
- **The checks**: `npm run lint:all`, `npm run typecheck:all` and `npm run test:all` are CI's gate for both packages in three commands, since an agent's shell allows no `cd` or `&&`.
- **Browser**: QA and the designer use the Playwright plugin (`/plugin install playwright@claude-plugins-official`) when it's installed, and QA can also run `e2e/shot.mjs` and `e2e/responsive-audit.mjs`. The Claude in Chrome tools stay denied: that browser is signed in to your accounts.
- **Skills**: the agents read the `magazin-*` skills for their area, and in runs the `magazin-ship` and `commit` skills are denied (a run never commits).
- **`npm run team`**: a package script the kit leaves out, made safe as "What keeps a run inside the repo" describes; the root `package.json` is read-only to runs because of it (`READ_ONLY_FILES` in `.claude/team.config.ts`).
- **`.claude/settings.local.json`** is untracked, so approving a permission in a normal session doesn't leave the folder dirty, which would stop the next run.
