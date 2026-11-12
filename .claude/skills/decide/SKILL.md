---
name: decide
description: "Makes and logs a product or technical decision without Leon during a /team run: checks earlier decisions, applies the hard limits and the decision rules, and writes the decision to the task's decisions.md. Use inside a /team run whenever a choice would otherwise go to Leon."
---

# decide: make a decision without Leon

During a `/team` run nobody answers questions, so you make the call, record why, and say how to undo it. Leon reviews every decision afterwards. Outside a `/team` run, ask Leon instead, as `CLAUDE.md` says.

## 1. Look it up first

A decision may already exist. Check, in this order:

1. The product spec, read as `## The spec` in `.claude/agents/product-manager.md` describes.
2. `CLAUDE.md`, and the project skills it lists (`magazin-domain` and `magazin-fiscal` above all).
3. Earlier decision records: the invariants in `ARCHITECTURE.md` and the rules in `CLAUDE.md`.
4. `docs/features/*/decisions.md`, but only entries marked `Review: approved` (Leon changes `pending` to `approved` when reviewing). A pending decision from another run is a suggestion, not a settled answer: decide it again here.
5. Your memory.

If it's answered there, follow it and cite the source. No new decision is needed.

## 2. Hard limits (never crossed)

- anything outside the repo, apart from reading the design folder in `.claude/team.config.ts`;
- pushing, merging, deploying or publishing anything;
- paid plans, sign-ups, creating accounts with outside services;
- a real secret in any file;
- upgrading a package `CLAUDE.md` pins;
- going against a decision Leon already made;
- writing to the product spec;
- adding a service (Docker, Redis, a queue) or any process beside the API;
- deleting or resetting a database (`seed:reset`, `db:reset`), or touching the server's `.env`, a server, or the Docker containers on this machine;
- editing or deleting an issued invoice, or changing invoice numbering, the sealed register or ATK receipts against `docs/FISCAL.md`;
- releasing the Android, iOS or desktop apps, or changing app ids and signing;
- lowering a coverage threshold;
- showing drivers or warehouse staff shop finance data or cost prices.

If every option crosses a limit, build no part of it. Leave a clear stub or TBD, log it as **Blocked, needs Leon**, and carry on with the rest of the task.

## 3. Choose

Go down this list. The first rule that separates the options decides:

1. **Fits the spec and the repo**: matches the product spec, earlier decisions and the patterns already in the code.
2. **Easy to undo**: prefer the option that is cheaper to change later (no data loss, no public URL or API contract that's hard to change).
3. **Smaller**: build the least that meets the requirement; leave extras as TBD.
4. **What users expect**: what the verified research shows most platforms do.
5. **Free and local**: what Node and SQLite can do inside the API before any outside service (a new service is a hard limit); the best free plan before a paid one.
6. **Less to maintain**: less new code, fewer new packages.
7. **The expert's pick**: the agent that owns the area recommended it.

## 4. Log it

Add it to `docs/features/<slug>/decisions.md`. Create the file with a `# Decisions: <task>` heading and the line "Made by the /team run; each waits for Leon's review."

```
## D3. Should a user's saved searches expire?

- Options: A) never; B) after 90 days without a visit; C) when the user chooses.
- Chosen: A, by rule 3 (smaller): the spec says nothing about expiry, and expiry can be added later.
- Undo: add an `expires_at` column and a cleanup job; existing rows keep working.
- Confidence: medium
- Review: pending
```

- Put ⚠ after the ID (`## D3 ⚠ …`) when the confidence is low or the decision is hard to undo. README's Review section lists those first.
- When a decision answers an item in an agent's "Decisions needed", note the D-id in that file's section or in `requirements.md`'s `## Decisions`.
- Then carry on. Never wait.
