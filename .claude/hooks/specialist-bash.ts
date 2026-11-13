// Claude Code PreToolUse hook (Bash) for the specialist agents in .claude/agents: their shell only
// reads, plus the few commands their role needs (tests for QA, read-only SQL for the database roles).
import { readFileSync } from "node:fs";
import { PSQL } from "../team.config.ts";
import { canonical, designFolder } from "./paths.ts";
import { pipeline } from "./shell.ts";

type HookInput = { tool_input?: { command?: string } };
type Rule = (words: string[]) => boolean;

const block = (reason: string): never => {
  console.error(
    `Blocked: a specialist's shell only reads (${reason}). Allowed: git diff/log/status/show/blame/ls-files, ls, cat, head, tail, wc, grep, rg, find (no actions), sort, cut, jq, diff, lsof, curl to localhost, <tool> --version, node scripts/mz.mjs <lookup>, joined only with |, plus your role's own commands. Describe anything else in your file.`,
  );
  process.exit(2);
};

const exact =
  (...commands: string[]): Rule =>
  (words) =>
    commands.includes(words.join(" "));
const startsWith =
  (...commands: string[]): Rule =>
  (words) =>
    commands.some((command) => command.split(" ").every((word, i) => words[i] === word));

const READERS = new Set(
  "cat head tail wc grep cut tr diff stat du pwd jq echo ls lsof ps which basename dirname realpath".split(
    " ",
  ),
);
const GIT_READS = new Set([
  "diff",
  "log",
  "status",
  "show",
  "rev-parse",
  "ls-files",
  "blame",
  "shortlog",
]);
const FIND_ACTIONS = new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-fls",
]);
const VERSIONED = new Set(["bun", "node", "npm", "pnpm", "yarn", "docker", "git", "python3"]);

const reader: Rule = (words) => READERS.has(words[0]);
const gitRead: Rule = ([git, sub = "", ...args]) =>
  git === "git" &&
  ((GIT_READS.has(sub) && !args.some((arg) => arg.startsWith("--output"))) ||
    (sub === "branch" && args.join(" ") === "--show-current"));
const find: Rule = ([command, ...args]) =>
  command === "find" && !args.some((arg) => FIND_ACTIONS.has(arg));
// rg's --pre and --hostname-bin run a program.
const ripgrep: Rule = ([command, ...args]) =>
  command === "rg" && !args.some((arg) => /^--(pre|hostname-bin)/.test(arg));
// sort: ordering flags only; others run a program (--compress-program) or write files (-o, -T).
const SORT_FLAGS = /^-[bdfhinruV]+$/;
const sort: Rule = ([command, ...args]) => {
  if (command !== "sort") return false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("-") || SORT_FLAGS.test(arg)) continue;
    if (/^-[kt]$/.test(arg)) i++;
    else if (!/^-k[\w.,]+$|^-t.$/.test(arg)) return false;
  }
  return true;
};
const version: Rule = (words) =>
  words.length === 2 && VERSIONED.has(words[0]) && words[1] === "--version";

// curl only to this machine's apps, and never to a file other than /dev/null.
const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d+)?(\/|$)/i;
const CURL_PLAIN =
  /^-[sSiIfvk]+$|^--(silent|show-error|include|head|fail|fail-with-body|verbose|insecure)$/;
const CURL_VALUED = new Set(
  "-X --request -H --header -d --data --data-raw --json -w --write-out -m --max-time -b --cookie -o --output".split(
    " ",
  ),
);
const localCurl: Rule = ([command, ...args]) => {
  if (command !== "curl") return false;
  let urls = 0;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (CURL_PLAIN.test(arg)) continue;
    if (CURL_VALUED.has(arg)) {
      const value = args[++i];
      if (value === undefined || ((arg === "-o" || arg === "--output") && value !== "/dev/null")) {
        return false;
      }
      // -w can write a file (%output{…}) or read its format from one (@file).
      if ((arg === "-w" || arg === "--write-out") && /%output|^@/i.test(value)) return false;
    } else if (LOCAL_URL.test(arg)) {
      urls++;
    } else {
      return false;
    }
  }
  return urls > 0;
};

// SQL against the dev database (PSQL in team.config.ts): one read statement inside a read-only
// transaction. A second statement could COMMIT and write, so none is allowed; nor psql or file commands.
const READ_STATEMENT = /^(SELECT|WITH|EXPLAIN|SHOW|TABLE|VALUES)\b/i;
const FORBIDDEN_SQL =
  /\\|\b(COPY|PROGRAM|lo_export|lo_import|dblink|pg_read_file|pg_read_binary_file|set_config)\b/i;
const readOnlySql: Rule = (words) => {
  if (!PSQL || words.length !== PSQL.length + 1 || !PSQL.every((word, i) => words[i] === word)) {
    return false;
  }
  const sql = words[PSQL.length];
  const statement = /^\s*SET\s+TRANSACTION\s+READ\s+ONLY\s*;(.*)$/is
    .exec(sql)?.[1]
    .trim()
    .replace(/;$/, "")
    .trim();
  return (
    statement !== undefined &&
    READ_STATEMENT.test(statement) &&
    !statement.includes(";") &&
    !FORBIDDEN_SQL.test(sql)
  );
};

const npmView: Rule = ([npm, view, ...args]) =>
  npm === "npm" && view === "view" && args.every((arg) => !arg.startsWith("-") || arg === "--json");

// Serving the design folder (team.config.ts) on localhost, so the designer can open it in a browser.
const serveDesigns: Rule = (words) =>
  designFolder !== undefined &&
  words.length === 8 &&
  words.slice(0, 3).join(" ") === "python3 -m http.server" &&
  /^\d{4,5}$/.test(words[3]) &&
  words.slice(4, 7).join(" ") === "--bind 127.0.0.1 --directory" &&
  canonical(words[7]) === canonical(designFolder);

const composeConfig: Rule = ([docker, compose, sub, ...args]) =>
  `${docker} ${compose} ${sub}` === "docker compose config" &&
  args.every((arg) => ["--services", "--volumes", "--images", "--networks"].includes(arg));

// The repo's lookups (scripts/mz.mjs), which only read; `i18n-add` writes, so it isn't one of them.
const MZ_LOOKUPS = new Set("routes api table tables perm code outline find tests big i18n".split(" "));
const mzLookup: Rule = ([node, script, sub = ""]) =>
  node === "node" && script === "scripts/mz.mjs" && MZ_LOOKUPS.has(sub);

const COMMON: Rule[] = [reader, gitRead, find, ripgrep, sort, version, localCurl, mzLookup];
// Each role's own commands, on top of COMMON. Keep them in step with the "Yours:" line in each agent.
const ROLES: Record<string, Rule[]> = {
  "product-researcher": [],
  "commercial-strategist": [],
  "research-verifier": [],
  "product-manager": [],
  "ui-ux-designer": [serveDesigns],
  "database-architect": [readOnlySql, exact("docker compose ps")],
  "backend-architect": [npmView],
  "security-engineer": [exact("npm audit", "npm audit --json")],
  "performance-engineer": [readOnlySql, exact("docker compose ps")],
  "code-reviewer": [exact("npm run lint:all", "npm run typecheck:all")],
  "qa-engineer": [
    exact("npm run dev", "npm --prefix backend run dev", "npm --prefix backend run demo:kosovo"),
    startsWith(
      "npm run test:all",
      "npm test",
      "npx vitest run",
      "npm run test:coverage",
      "npm --prefix backend test",
      "npm --prefix backend run test:coverage",
      "node e2e/shot.mjs",
      "APP_LANG=sq node e2e/shot.mjs",
      "FULL=1 node e2e/shot.mjs",
      "WEB_URL=http://localhost:5173 node e2e/responsive-audit.mjs",
      "WEB_URL=http://localhost:5173 APP_LANG=sq node e2e/responsive-audit.mjs",
    ),
  ],
  "devops-engineer": [npmView, composeConfig, exact("docker compose ps")],
};

const check = (role: string | undefined, input: HookInput) => {
  const rules = ROLES[role ?? ""] ?? block(`unknown agent ${role ?? "(none)"}`);
  const segments =
    pipeline(input.tool_input?.command ?? "") ??
    block("no redirects, ;, &&, $( ) or other shell syntax");
  for (const words of segments) {
    if (![...COMMON, ...rules].some((rule) => rule(words))) {
      block(`${words.join(" ")} isn't one of ${role}'s commands`);
    }
  }
};

try {
  check(process.argv[2], JSON.parse(readFileSync(0, "utf8")) as HookInput);
} catch (error) {
  block(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
}
