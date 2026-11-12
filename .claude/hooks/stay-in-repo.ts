// Claude Code PreToolUse hook for autonomous sessions (.claude/autonomous.json): the file tools stay
// inside the repo and away from its guarded files, with a few read-only folders outside it.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { canonical, designFolder, isGuarded, isUnder, repoRoot } from "./paths.ts";

type HookInput = {
  cwd?: string;
  tool_name?: string;
  tool_input?: { file_path?: string; notebook_path?: string; path?: string };
};

const WRITE_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);

const block = (reason: string): never => {
  console.error(
    `Blocked: autonomous sessions keep the file tools inside the repo and away from its guarded files (${reason}). Find another way, or log it in the task's README as blocked.`,
  );
  process.exit(2);
};

/** Claude Code's folder for this project: its memory and the tool results it saved are readable. */
const readableClaudeFile = (path: string): boolean => {
  // Claude Code names a project's folder after its path, e.g. -Users-me-code-my-app.
  const project = canonical(
    join(homedir(), ".claude", "projects", repoRoot.replace(/[^a-zA-Z0-9]/g, "-")),
  );
  if (!isUnder(path, project)) return false;
  const parts = relative(project, path).split(sep);
  return parts[0] === "memory" || parts.includes("tool-results");
};

const check = (input: HookInput) => {
  const target =
    input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? input.tool_input?.path;
  if (!target) return;
  const path = canonical(resolve(input.cwd ?? repoRoot, target));
  const writes = WRITE_TOOLS.has(input.tool_name ?? "");
  const scratch = canonical(`/tmp/claude-${process.getuid?.() ?? 0}`);

  if (writes) {
    if (isGuarded(path)) block(`writing ${target}`);
    if (isUnder(path, canonical(repoRoot)) || isUnder(path, scratch)) return;
    block(`writing ${target}`);
  }
  const readOnly = [
    join(homedir(), ".claude", "plugins"),
    ...(designFolder ? [designFolder] : []),
  ].map(canonical);
  if ([canonical(repoRoot), scratch, ...readOnly].some((folder) => isUnder(path, folder))) return;
  if (readableClaudeFile(path)) return;
  block(`reading ${target}`);
};

try {
  check(JSON.parse(readFileSync(0, "utf8")) as HookInput);
} catch (error) {
  block(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
}
