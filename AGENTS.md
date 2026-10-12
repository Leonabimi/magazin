# AGENTS.md

The working guide for this repository is **[`CLAUDE.md`](CLAUDE.md)**. Read it
first: the repo map, commands, rules and definition of done. Then read
[`ARCHITECTURE.md`](ARCHITECTURE.md) for how the system is built.

To find code without reading whole files, use `node scripts/mz.mjs` (run it
with no arguments for the list). Task recipes are in `.claude/skills/*/SKILL.md`
(navigate, domain, endpoint, screen, schema, verify).

Quick checks before you finish a change:

```sh
npm run lint && npm run typecheck && npm run test:coverage && (cd backend && npm run test:coverage) && node scripts/i18n-check.mjs && node scripts/docs-check.mjs && npm run build
```
