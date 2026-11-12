// Claude Code PreToolUse hook (Edit|Write) for the specialist agents in .claude/agents: each writes
// only its own file in a task folder; code, README, decisions and commit plans are the orchestrator's.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { canonical, isGuarded, isUnder, repoRoot } from "./paths.ts";

type HookInput = { cwd?: string; tool_input?: { file_path?: string; notebook_path?: string } };

// The file (or folder, ending in "/") each agent owns inside docs/features/<task>/.
const OWN_FILES: Record<string, string[]> = {
  "product-researcher": ["research.md"],
  "commercial-strategist": ["commercial.md"],
  "research-verifier": ["verification.md"],
  "product-manager": ["requirements.md"],
  "ui-ux-designer": ["design.md", "mockups/"],
  "database-architect": ["database.md"],
  "backend-architect": ["backend.md"],
  "security-engineer": ["security.md"],
  "performance-engineer": ["performance.md"],
  "code-reviewer": ["review.md"],
  "qa-engineer": ["qa.md"],
  "devops-engineer": ["devops.md"],
};
const TASK_BRANCH = /^(?:feat|fix|perf|refactor|chore|docs)\/([a-z0-9][a-z0-9-]*)$/;

const block = (reason: string): never => {
  console.error(
    `Blocked: a specialist agent writes only its own file in docs/features/<task>/ (${reason}). Describe anything else in your file and leave it to the orchestrator.`,
  );
  process.exit(2);
};

const check = (role: string | undefined, input: HookInput) => {
  const owned = OWN_FILES[role ?? ""] ?? block(`unknown agent ${role ?? "(none)"}`);
  const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (!target) return;
  const requested = resolve(input.cwd ?? repoRoot, target);
  const path = canonical(requested);
  const features = canonical(join(repoRoot, "docs", "features"));
  if (!isUnder(path, features) || isGuarded(path)) block(`not ${relative(repoRoot, requested)}`);

  const [task = "", ...rest] = relative(features, path).split(sep);
  const file = rest.join("/");
  // On a /team branch, only that task's folder; elsewhere (an agent called by name), any task.
  const branch = spawnSync("git", ["branch", "--show-current"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const current = TASK_BRANCH.exec(branch.stdout.trim())?.[1];
  if (current && task !== current) block(`the task on this branch is ${current}, not ${task}`);
  const mine = owned.some((own) =>
    own.endsWith("/") ? file.startsWith(own) && file.length > own.length : file === own,
  );
  if (!/^[a-z0-9][a-z0-9-]*$/.test(task) || !mine) {
    block(`${role} writes ${owned.join(" or ")}, not ${task}/${file}`);
  }
};

try {
  check(process.argv[2], JSON.parse(readFileSync(0, "utf8")) as HookInput);
} catch (error) {
  block(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
}
