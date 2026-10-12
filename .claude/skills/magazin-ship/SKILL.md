---
name: magazin-ship
description: Commit and open a pull request for a Magazin change the way this repo does it — branch/worktree checks, commit message style, the Why / What / Verification PR body, stacked PRs, and what to do when CI or a review comes back. Use when committing, pushing, opening or updating a PR in this repo.
---

# Shipping a change

## Before committing

1. `git branch --show-current` — never `main`. Several sessions may share the
   folder: if the branch isn't yours, `git worktree add ../magazin-<topic> -b <branch>`.
2. The `magazin-verify` gate is green (say which checks you ran; never claim one you didn't).
3. Docs updated in the same change (`CLAUDE.md` → Definition of done, item 4).
4. `git status --short`: no screenshots, `.db` files, `coverage/`, `e2e/report/` or stray logs.

## Commit message

Subject: what a person gets, in plain words, no type prefix, no trailing period
(`Payments and drivers' cash days use the workspace's date, not UTC`).
Body: what was wrong or missing and why this fixes it; name the tests that
prove it ("3 of them fail on main"). Wrap at ~76 columns.

## PR body (house style — copy this shape)

```md
## Why
<the problem in one or two sentences, from the user's side>

## What
- **<area>:** <what changed and the effect>. <edge cases handled>.
- Docs: <which docs changed>.

## Verification
- New tests in `<file>` (<what they cover>); <N> fail on `main`.
- <N> app tests with coverage, lint, typecheck, i18n-check, docs-check, build; <N> API tests with coverage.
- <browser check / screenshot if layout changed>.
```

Plain words, no marketing; describe behavior, not files. If another open PR
touches the same lines, say how they relate ("#52/#53 don't touch these lines").

## Stacked PRs

A PR built on another names its base in the body ("Stacked on #52; merge that
first"). Merge the oldest base first; after it merges, merge `main` into the
next branch (no rebase/force-push on a branch others use).

**Sibling PRs (two built on the same base) can break each other silently.**
Git reports a text conflict, but not two PRs that each add the same function
(`localDay` in `format.ts` did this: both merged "cleanly", typecheck then failed
with a duplicate declaration). Before opening a PR while others are open:

```sh
git fetch origin
git merge-tree --write-tree origin/main origin/<other-branch> >/dev/null && echo clean   # text conflicts
git worktree add ../mz-combo origin/<your-branch> --detach && cd ../mz-combo \
  && git merge --no-edit origin/<other-branch> && npm run typecheck              # duplicate/renamed code
```

If they collide, merge the earlier PR into the later one, resolve once, run the
full gate, and say "This PR now contains #N" on the later PR.

## After opening

- CI red: read only the failing job's log tail, reproduce that one command
  locally, fix, re-run the gate, push one validated commit.
- Review comment: small and clear → fix and push; larger or a design question →
  reply with a proposal and ask the author.
- Never lower coverage thresholds, skip tests, or push an empty commit to re-run CI.
