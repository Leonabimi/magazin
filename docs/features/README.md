# Task folders (`/team`)

Each `/team` run writes one folder here, `docs/features/<task>/`, and commits
it with the task's code. The folder is how a stopped run resumes
(`/team <task>`), and how Leon reviews what a run decided.

| File | Written by |
|---|---|
| `README.md` | the run: route, steps, build order, and what to review |
| `research.md`, `commercial.md`, `verification.md` | product-researcher, commercial-strategist, research-verifier |
| `requirements.md` | product-manager |
| `design.md`, `mockups/` | ui-ux-designer |
| `database.md`, `backend.md` | database-architect, backend-architect |
| `security.md`, `performance.md`, `devops.md` | security, performance and DevOps engineers |
| `review.md`, `qa.md` | code-reviewer, qa-engineer |
| `decisions.md` | the run, through the `decide` skill; Leon changes `Review: pending` to `approved` |
| `commits.md` | the run: the planned commits, which the `commit` skill applies |

Only decisions marked `Review: approved` bind later runs. How runs work and
why each guard exists: [`../TEAM.md`](../TEAM.md).
