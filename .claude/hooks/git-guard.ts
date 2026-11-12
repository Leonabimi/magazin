// Claude Code PreToolUse hook (Bash) for autonomous sessions: the orchestrator's shell may only
// READ with git. Commits, pushes and history changes happen through the commit skill, which the
// owner runs; it calls git from a script, not the Bash tool, so this hook doesn't see those.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pipeline } from "./shell.ts";

type HookInput = { tool_input?: { command?: string } };

// Commands that run their arguments as a command; if any of them touches git, refuse the whole line.
// `git -c pager=…`, `git grep -O`, `git diff --ext-diff` and the like all run a program too, so the
// safe rule is: a bare `git <read>` only, with no option before the subcommand.
const RUNNERS = new Set(
  "sh bash zsh dash ksh env command nohup nice caffeinate stdbuf xargs sudo time timeout eval exec builtin source . watch script bun bunx node deno npm npx pnpm yarn python python3 perl ruby php Rscript make".split(
    " ",
  ),
);
// git subcommands that only read: no commit, no history change, no branch write, no network.
const READ = new Set(
  "status diff log show rev-parse ls-files ls-tree cat-file blame shortlog merge-base check-ref-format describe rev-list name-rev show-ref for-each-ref grep symbolic-ref var version help".split(
    " ",
  ),
);
// Long options that run a program or write a file through a reading subcommand.
const DANGEROUS_LONG = [
  "--output",
  "--open-files-in-pager",
  "--ext-diff",
  "--textconv",
  "--filters",
  "--upload-pack",
  "--receive-pack",
  "--exec",
];
// git expands unambiguous abbreviations (`--open`) and bundles short flags (`-nO<pager>`), so block
// any option that is or abbreviates a dangerous long one, and any short cluster holding an "O".
const isDangerousOption = (word: string): boolean => {
  if (!word.startsWith("-")) return false;
  if (!word.startsWith("--")) return /O/.test(word);
  const name = word.split("=")[0];
  if (name === "--") return false;
  return DANGEROUS_LONG.some((long) => long.startsWith(name) || name.startsWith(long));
};

// git as its own token, including inside a quoted string like "git commit"; not inside "simple-git".
const mentionsGit = (words: string[]): boolean =>
  words.some((word) => /(^|\s)git([\s-]|$)/.test(word.replace(/["'\\]/g, "")));

const block = (reason: string): never => {
  console.error(
    `Blocked: an autonomous run may only read with git, as a bare \`git <read>\` (${reason}). Commits and history changes go through the commit skill, which the owner runs.`,
  );
  process.exit(2);
};

/** `words` starts at a bare git invocation; allow only a reading subcommand or a branch move/create. */
const checkGit = (words: string[]) => {
  if (words.some(isDangerousOption)) block(`${words.join(" ")} runs a program`);
  const sub = words[1];
  if (!sub) block("a bare git command");
  // No option is allowed before the subcommand: -c, -C, --exec-path, --git-dir can each run code or
  // reach another repo. The orchestrator never needs one.
  if (sub.startsWith("-")) block(`the option ${sub} before a git subcommand`);
  const rest = words.slice(2);
  if (READ.has(sub)) return;
  // Changing to, or creating, a branch is allowed; forcing or discarding changes is not.
  if (sub === "switch" && !rest.some((arg) => /^(-f|--force|--discard-changes|-C)$/.test(arg))) {
    return;
  }
  // Listing branches is allowed; creating, deleting, renaming or moving one is not.
  if (sub === "branch") {
    const writes = rest.some(
      (arg) =>
        !arg.startsWith("-") ||
        /^(-[dDmMcCfu]|--(delete|move|copy|force|set-upstream|edit-description|unset-upstream))/.test(
          arg,
        ),
    );
    if (!writes) return;
  }
  block(`git ${sub} ${rest.join(" ")}`.trim());
};

const check = (input: HookInput) => {
  const command = (input.tool_input?.command ?? "").trim();
  if (!/\bgit\b|\bgit-/.test(command.replace(/["'\\]/g, ""))) return;
  const segments =
    pipeline(command) ?? block("a command that runs git must be plain words, quotes and |");
  for (const segment of segments) {
    // Peel off leading `VAR=val` env assignments, so `FOO=bar git commit` is still seen as git.
    // git takes helper programs and config straight from the environment (GIT_PAGER,
    // GIT_EXTERNAL_DIFF, GIT_SSH*, GIT_CONFIG_*, GIT_DIR, LD_PRELOAD…), so `GIT_PAGER=x git log`
    // would run a program through a read. The orchestrator never needs an env prefix on git: refuse.
    let words = [...segment];
    let hadEnv = false;
    while (words.length > 0 && /^[A-Za-z_]\w*=/.test(words[0])) {
      words = words.slice(1);
      hadEnv = true;
    }
    if (words.length === 0) continue;
    const name = basename(words[0]);
    if ((name === "git" || name.startsWith("git-")) && hadEnv) {
      block(`environment assignments before ${name} (they can make git run a program)`);
    }
    if (name === "git") checkGit(words);
    else if (name.startsWith("git-")) block(`${name} isn't allowed`);
    // A runner (shell, wrapper, interpreter, make…) that touches git could invoke a write.
    else if (RUNNERS.has(name) && mentionsGit(words))
      block(`${name} running git (${segment.join(" ")})`);
  }
};

try {
  check(JSON.parse(readFileSync(0, "utf8")) as HookInput);
} catch (error) {
  block(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
}
