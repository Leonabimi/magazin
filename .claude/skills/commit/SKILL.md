---
name: commit
description: "Commits a /team run's work from its commit plan (docs/features/<task>/commits.md), several commits in one go, after the after-run review. Use when Leon asks to commit on the autonomous branch or names a commit plan; for an ordinary commit, use magazin-ship."
model: sonnet
effort: low
allowed-tools: "Bash(node .claude/scripts/commit-plan.ts *) Bash(node .claude/scripts/after-run.ts*) Bash(npm run lint:all) Bash(npm run typecheck:all) Bash(npm run test:all)"
---

# commit: apply the commit plan

Leon asked to commit. A `/team` run has already planned the commits in `docs/features/<task>/commits.md`: their messages and the paths in each. `.claude/scripts/commit-plan.ts` applies them, so this takes only a few steps.

0. **On the `autonomous` branch** (where runs leave their work, under `docs/features/<task>/`): run the after-run routine first, because committing runs any git hooks from `node_modules`, which the run could have changed without a trace in git.
   - Run `node .claude/scripts/after-run.ts` and show Leon its "Read these first" list and every `package.json` diff, in plain words.
   - Ask Leon (one question) whether to rebuild `node_modules` and commit. Only on yes, run `node .claude/scripts/after-run.ts --reinstall`. No package in these lockfiles needs an install script on Linux (better-sqlite3 ships prebuilt binaries), so the checks can run right away.
   - Then re-run `npm run lint:all`, `npm run typecheck:all` and `npm run test:all`. The run's own "checks pass" isn't proof. If any fails, stop and show the failure; don't commit.
1. Run `node .claude/scripts/commit-plan.ts check`. It finds the current branch's plan — and when several tasks share `autonomous`, the one still waiting to commit; add the plan's path when Leon named a task.
2. If it reports problems, show them in plain words and stop:
   - a changed path that no commit lists;
   - a listed path with no changes;
   - the wrong branch.
   Edit `commits.md` only as Leon says, then check again.
3. Run `node .claude/scripts/commit-plan.ts run`. It unstages everything, then runs `git add` and `git commit` for each planned commit in order, and prints the log. Any git hooks still run on every commit.
4. If a commit fails, show the error. When a commit-message check rejected the message, fix the message in `commits.md` and run `run` again: it skips the commits already made. Never use `--no-verify`.
5. Show the new commits (`git log --oneline <base>..HEAD`). Never push or merge unless Leon asks.

## No plan yet

When the current branch has no plan (work done outside `/team`), write one in your scratchpad directory, show it to Leon, then pass its path to `check` and `run`. The format:

```
# Commit plan: <what changed>

Branch: <current branch>
Base: <the commit the work started from>

## <what a person gets, in plain words>
- backend/<path>
- src/<path>

## <the docs that changed with it>
- docs/<path>
```

- Each heading is the commit's subject, as the `magazin-ship` skill says: what a person gets, in plain words, with no type prefix and no trailing period ("Payments use the workspace's date, not UTC").
- Lines under a heading that don't start with `- ` become the commit's body.
- Order the commits so each builds on the ones before it (the API (`backend/`) first, then the app (`src/`), then `e2e/` and the docs, with the task folder last).
- Every changed path belongs to exactly one commit; a folder ending in `/` covers everything under it.
