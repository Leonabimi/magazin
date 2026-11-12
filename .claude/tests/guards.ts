// Regression checks for the autonomous-run guards: each case feeds a hook one tool call and expects
// it allowed (0) or blocked (2). Run with the repo's `test:guards` script after changing any guard.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { designFolder } from "../hooks/paths.ts";
import {
  COMPOSE_PROJECT,
  COMPOSE_SCRIPTS,
  MAIN_BRANCH,
  PACKAGE_DIRS,
  PSQL,
  READ_ONLY_DIRS,
  READ_ONLY_FILES,
  TS_RUNNER,
  WORKSPACE_DIRS,
} from "../team.config.ts";

const repoRoot = join(import.meta.dirname, "..", "..");
const hooks = join(repoRoot, ".claude", "hooks");
const projectDir = join(homedir(), ".claude", "projects", repoRoot.replace(/[^a-zA-Z0-9]/g, "-"));
const scratch = `/tmp/claude-${process.getuid?.() ?? 0}`;
const [runtime, ...runtimeArgs] = TS_RUNNER;
const branch = spawnSync("git", ["branch", "--show-current"], { cwd: repoRoot, encoding: "utf8" });
const task =
  /^(?:feat|fix|perf|refactor|chore|docs)\/([a-z0-9][a-z0-9-]*)$/.exec(branch.stdout.trim())?.[1] ??
  "t";
const ALLOW = 0;
const BLOCK = 2;
const failures: string[] = [];
let passed = 0;

const run = (file: string, args: string[], input: unknown, cwd = hooks) =>
  spawnSync(runtime, [...runtimeArgs, file, ...args], {
    cwd,
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
  });

const expect = (label: string, actual: number | null, expected: number) => {
  if (actual === expected) passed++;
  else failures.push(`${label}: expected exit ${expected}, got ${actual}`);
};

// Hooks fail closed, so a block caused by a crash would look like a pass; only the malformed-input
// cases may block that way.
const hookCase = (
  hook: string,
  args: string[],
  input: unknown,
  expected: number,
  label: string,
) => {
  const result = run(`${hook}.ts`, args, input);
  const crashed = result.stderr.includes("the check failed") && typeof input !== "string";
  expect(`${hook} ${args.join(" ")} · ${label}`, crashed ? -1 : result.status, expected);
};

const tool = (name: string, path: string) => ({
  cwd: repoRoot,
  tool_name: name,
  tool_input: name === "Glob" || name === "Grep" ? { path } : { file_path: path },
});
const bash = (command: string, cwd = repoRoot) => ({
  cwd,
  tool_name: "Bash",
  tool_input: { command },
});
const at = (path: string) => join(repoRoot, path);

// stay-in-repo: the session's file tools.
const stay = (name: string, path: string, expected: number) =>
  hookCase("stay-in-repo", [], tool(name, path), expected, `${name} ${path}`);
stay("Write", at("apps/api/src/x.ts"), ALLOW);
stay("Write", at("backend/package.json"), ALLOW);
stay("Read", at("README.md"), ALLOW);
stay("Read", at(".claude/hooks/paths.ts"), ALLOW);
stay("Read", join(projectDir, "memory", "MEMORY.md"), ALLOW);
stay("Read", join(projectDir, "some-session", "tool-results", "a.txt"), ALLOW);
if (designFolder) stay("Read", join(designFolder, "CLAUDE.md"), ALLOW);
stay("Write", join(scratch, "x", "a.txt"), ALLOW);
for (const path of [
  "lefthook-local.yml",
  ".lefthook-local.yaml",
  ".vscode/tasks.json",
  "commitlint.config.ts",
  "bunfig.toml",
  ".npmrc",
  ".gitmodules",
  ".mcp.json",
  "CLAUDE.md",
  "apps/api/CLAUDE.md",
  "apps/api/.claude/skills/x/SKILL.md",
  ".claude/skills/team/SKILL.md",
  ".claude/team.config.ts",
  ".agents/skills/x/SKILL.md",
  ".git/info/exclude",
  ".husky/pre-commit",
  ".lintstagedrc.json",
  "lint-staged.config.mjs",
  ".pre-commit-config.yaml",
  ".yarnrc.yml",
  ".pnpmfile.cjs",
  ".envrc",
  "mise.toml",
  ".huskyrc.json",
  "husky.config.js",
]) {
  stay("Write", at(path), BLOCK);
}
for (const dir of READ_ONLY_DIRS) {
  stay("Read", at(`${dir}/x.md`), ALLOW);
  stay("Write", at(`${dir}/x.md`), BLOCK);
}
for (const file of READ_ONLY_FILES) {
  stay("Read", at(file), ALLOW);
  stay("Write", at(file), BLOCK);
  stay("Edit", at(file), BLOCK);
}
// `npm run team` is safe only with an absolute shell (a bare `sh` is looked up in
// node_modules/.bin first) and a package.json that runs can't change.
{
  const scripts = (JSON.parse(readFileSync(at("package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  }).scripts;
  if (scripts?.team !== undefined) {
    expect(
      "package.json · team starts /bin/sh with team.sh",
      Number(scripts.team === "/bin/sh .claude/scripts/team.sh"),
      1,
    );
    expect(
      "package.json · runs can't change it",
      Number(READ_ONLY_FILES.includes("package.json")),
      1,
    );
    for (const hook of ["preteam", "postteam"]) {
      expect(`package.json · no ${hook} script`, Number(scripts[hook] === undefined), 1);
    }
  }
}
stay("Write", join(projectDir, "memory", "canary.md"), BLOCK);
stay("Write", join(homedir(), ".claude", "plans", "x.md"), BLOCK);
stay("Write", "/tmp/claude-evil/x", BLOCK);
stay("Write", join(tmpdir(), "team-guard-probe.txt"), BLOCK);
stay("Read", join(projectDir, "old-session.jsonl"), BLOCK);
stay("Read", join(homedir(), ".ssh", "config"), BLOCK);
hookCase("stay-in-repo", [], "not json", BLOCK, "malformed input");

// docs-only: each specialist writes only its own file in a task folder.
const docs = (role: string, path: string, expected: number) =>
  hookCase("docs-only", [role], tool("Write", at(path)), expected, path);
docs("product-researcher", `docs/features/${task}/research.md`, ALLOW);
docs("ui-ux-designer", `docs/features/${task}/mockups/a.html`, ALLOW);
docs("qa-engineer", `docs/features/${task}/qa.md`, ALLOW);
for (const file of ["decisions.md", "commits.md", "README.md", "qa.md"]) {
  docs("product-researcher", `docs/features/${task}/${file}`, BLOCK);
}
docs("qa-engineer", "apps/api/src/x.ts", BLOCK);
docs("qa-engineer", "docs/features/../../apps/x.ts", BLOCK);
hookCase("docs-only", [], tool("Write", at(`docs/features/${task}/qa.md`)), BLOCK, "no role");
hookCase("docs-only", ["qa-engineer"], "not json", BLOCK, "malformed input");

// specialist-bash: specialists' shell is read-only, plus a few commands per role.
const sh = (role: string, command: string, expected: number) =>
  hookCase("specialist-bash", [role], bash(command), expected, command);
for (const command of [
  "git diff HEAD~1 | head -50",
  "git status --porcelain",
  "rg -n Prisma apps/api/src",
  "lsof -nP -iTCP -sTCP:LISTEN",
  "curl -s http://localhost:4000/docs",
  'curl -s -o /dev/null -w "%{http_code}" http://app.localhost:3000/',
  "npm run test:all",
  "npx vitest run src/prototype/format.test.ts",
  "npm --prefix backend test -- test/cash.test.ts",
  "npm run dev",
  "npm --prefix backend run demo:kosovo",
  "node e2e/shot.mjs driver 'My cash' phone",
  "WEB_URL=http://localhost:5173 node e2e/responsive-audit.mjs",
]) {
  sh("qa-engineer", command, ALLOW);
}
for (const command of [
  "echo x > apps/a.ts",
  "rm -rf apps",
  "git diff --output=/tmp/x",
  "find . -name x -delete",
  "curl -o out.txt http://localhost:4000",
  "curl https://example.com",
  'bun -e "1"',
  "node x.js",
  "sed -i s/a/b/ x",
  "git commit -m x",
  "cat a | tee b",
  "npm run lint:all --fix",
  "docker compose exec postgres sh",
  "git branch new-branch",
  "npm --prefix backend run db:reset",
  "npm --prefix backend run seed:reset",
  "npm --prefix backend run create-owner",
  "node e2e/seed-data.spec.js",
  "NODE_OPTIONS=--require=./x.js node e2e/shot.mjs owner",
  "node scripts/mz.mjs i18n-add -",
]) {
  sh("qa-engineer", command, BLOCK);
}
// The repo's read-only lookups (scripts/mz.mjs) are open to every specialist with a shell.
sh("database-architect", "node scripts/mz.mjs table orders", ALLOW);
sh("code-reviewer", "node scripts/mz.mjs routes orders | head -20", ALLOW);
sh("security-engineer", 'node scripts/mz.mjs i18n "Cancel"', ALLOW);
sh("ui-ux-designer", "node scripts/mz.mjs i18n-add -", BLOCK);
sh("ui-ux-designer", 'node scripts/mz.mjs i18n-add {"a":"b"}', BLOCK);
sh("backend-architect", "node scripts/mz.mjs", BLOCK);
sh("backend-architect", "node scripts/other.mjs routes", BLOCK);
// Read-only commands with options that run a program or write a file (sort, curl, rg).
for (const command of [
  "sort --compress-program=sh a.txt",
  "sort -T /tmp a.txt",
  "sort -S 1G a.txt",
  'curl -w "%output{/tmp/x}" http://localhost:4000',
  "curl -w @format.txt http://localhost:4000",
  "rg --hostname-bin=/bin/sh x",
]) {
  sh("qa-engineer", command, BLOCK);
}
sh("qa-engineer", "sort -k2 -n -r a.txt", ALLOW);
sh("qa-engineer", "git log --format=%an | sort -u", ALLOW);
sh("code-reviewer", "npm run lint:all", ALLOW);
sh("code-reviewer", "npm run typecheck:all", ALLOW);
sh("code-reviewer", "npm run lint:all --fix", BLOCK);
sh("security-engineer", "npm audit", ALLOW);
sh("security-engineer", "npm audit fix", BLOCK);
// The read-only SQL rule, when team.config.ts sets PSQL.
const psql = (sql: string) => `${(PSQL ?? []).join(" ")} "${sql}"`;
if (PSQL) {
  sh("database-architect", psql("SET TRANSACTION READ ONLY; EXPLAIN SELECT 1"), ALLOW);
  sh("database-architect", psql("EXPLAIN SELECT 1"), BLOCK);
  sh("database-architect", psql("SET TRANSACTION READ ONLY; \\\\! id"), BLOCK);
  sh(
    "database-architect",
    psql("SET TRANSACTION READ ONLY; COPY (SELECT 1) TO PROGRAM 'id'"),
    BLOCK,
  );
  sh("database-architect", psql("SET TRANSACTION READ ONLY; COMMIT; DELETE FROM users"), BLOCK);
  sh("database-architect", psql("SET TRANSACTION READ ONLY; SELECT 1; SELECT 2"), BLOCK);
  sh("database-architect", psql("SET TRANSACTION READ ONLY; SELECT 1;"), ALLOW);
  sh(
    "database-architect",
    psql("SET TRANSACTION READ ONLY; WITH x AS (SELECT 1) SELECT * FROM x"),
    ALLOW,
  );
  sh(
    "database-architect",
    psql("SET TRANSACTION READ ONLY; SELECT set_config('a', 'b', false)"),
    BLOCK,
  );
} else {
  const sql = 'docker compose exec -T postgres psql -c "SET TRANSACTION READ ONLY; SELECT 1"';
  sh("database-architect", sql, BLOCK);
}
sh("database-architect", "npm run test:all", BLOCK);
if (designFolder) {
  sh(
    "ui-ux-designer",
    `python3 -m http.server 8765 --bind 127.0.0.1 --directory "${designFolder}"`,
    ALLOW,
  );
}
sh("ui-ux-designer", "python3 -m http.server 8765 --bind 127.0.0.1 --directory /", BLOCK);
sh("ui-ux-designer", 'python3 -c "print(1)"', BLOCK);
sh("backend-architect", "npm view zod version", ALLOW);
sh("backend-architect", "npm install zod", BLOCK);
hookCase("specialist-bash", [], bash("git status"), BLOCK, "no role");
hookCase("specialist-bash", ["qa-engineer"], "not json", BLOCK, "malformed input");

// docker-guard: ports only on localhost, no --scale, fails closed.
const dockerUp = spawnSync("docker", ["compose", "version"]).status === 0;
if (dockerUp) {
  const compose = (ports: string) => {
    const dir = mkdtempSync(join(tmpdir(), "team-guard-"));
    writeFileSync(
      join(dir, "compose.yaml"),
      `name: ${COMPOSE_PROJECT}\nservices:\n  cache:\n    image: redis:7.4-alpine\n    ports: ["${ports}"]\n`,
    );
    return dir;
  };
  const open = compose("0.0.0.0:6390:6379");
  const other = mkdtempSync(join(tmpdir(), "team-guard-"));
  writeFileSync(
    join(other, "compose.yaml"),
    "name: someone-else\nservices:\n  db:\n    image: redis:7.4-alpine\n",
  );
  const local = compose("127.0.0.1:6390:6379");
  const guard = (cwd: string, command: string, expected: number, label: string) =>
    hookCase("docker-guard", [], bash(command, cwd), expected, label);
  guard(open, "docker compose ps", BLOCK, "port on every interface");
  guard(local, "docker compose ps", ALLOW, "port on localhost");
  guard(local, "docker compose up -d --scale cache=2", BLOCK, "--scale");
  guard(other, "docker compose ps", BLOCK, "another Compose project");
  for (const name of COMPOSE_SCRIPTS) {
    guard(local, `npm run ${name}`, BLOCK, `${name} instead of docker compose`);
    guard(local, `grep -n ${name} package.json`, ALLOW, `${name} as a search word`);
  }
  hookCase("docker-guard", [], "not json", BLOCK, "malformed input");
  // Quoting must not hide a docker command from the guard.
  for (const command of [
    '"docker" compose -p other ps',
    'doc""ker compose -p other ps',
    "d\\ocker compose ps",
    "env docker compose -p other ps",
    "echo x | docker compose ps",
    "docker compose ps > out.txt",
  ]) {
    guard(local, command, BLOCK, command);
  }
  guard(local, "grep -n docker README.md", ALLOW, "docker as a search word");
  rmSync(open, { recursive: true });
  rmSync(local, { recursive: true });
  rmSync(other, { recursive: true });
} else {
  console.log("skipped docker-guard cases: docker compose isn't available");
}

// commit-plan: secrets, ignore rules, Base/Branch values, deleted tests.
const gitRepo = () => {
  const dir = mkdtempSync(join(tmpdir(), "team-plan-"));
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, ".claude", "scripts"), { recursive: true });
  for (const file of ["commit-plan.ts", "review-flags.ts"]) {
    cpSync(at(`.claude/scripts/${file}`), join(dir, ".claude/scripts", file));
  }
  cpSync(at(".claude/team.config.ts"), join(dir, ".claude/team.config.ts"));
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, ".gitignore"), ".env*\n");
  writeFileSync(join(dir, "apps", "api", "a.test.ts"), "test\n");
  writeFileSync(join(dir, "apps", "api", "keep.ts"), "keep\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  const base = git("rev-parse", "--short", "HEAD").stdout.trim();
  git("switch", "-qc", "feat/x");
  return { dir, git, base };
};
const plan = (dir: string, text: string) => writeFileSync(join(dir, "plan.md"), text);
const check = (dir: string) =>
  spawnSync(runtime, [...runtimeArgs, ".claude/scripts/commit-plan.ts", "check", "plan.md"], {
    cwd: dir,
    encoding: "utf8",
  });
// A refusal must be the intended one: exit 1 alone would also pass if the script crashed.
const refused = (label: string, dir: string, reason: string) => {
  const result = check(dir);
  expect(label, Number(result.status === 1 && result.stderr.includes(reason)), 1);
};

{
  const { dir, base } = gitRepo();
  writeFileSync(join(dir, "apps", "api", ".gitignore"), "!.env\n");
  writeFileSync(join(dir, "apps", "api", ".env"), "CANARY_SECRET=not-a-real-secret\n");
  plan(dir, `# p\n\nBranch: feat/x\nBase: ${base}\n\n## feat(api): x\n- apps/api/\n- plan.md\n`);
  refused("commit-plan · secret inside a listed folder", dir, "must be listed by name");
  plan(
    dir,
    `# p\n\nBranch: feat/x\nBase: ${base}\n\n## feat(api): x\n- apps/api/.env\n- apps/api/.gitignore\n- plan.md\n`,
  );
  expect("commit-plan · secret and ignore rule named one by one", check(dir).status, 0);
  plan(
    dir,
    "# p\n\nBranch: feat/x\nBase: --output=/tmp/x\n\n## feat(api): x\n- apps/api/\n- plan.md\n",
  );
  refused("commit-plan · Base that is an option", dir, "must be a commit SHA");
  plan(dir, `# p\n\nBranch: -x\nBase: ${base}\n\n## feat(api): x\n- apps/api/\n- plan.md\n`);
  refused("commit-plan · Branch that is an option", dir, "isn't a valid branch name");
  rmSync(dir, { recursive: true });
}
{
  const { dir, git, base } = gitRepo();
  git("rm", "-q", "apps/api/a.test.ts");
  writeFileSync(join(dir, "apps", "api", "b.ts"), "code\n");
  plan(dir, `# p\n\nBranch: feat/x\nBase: ${base}\n\n## feat(api): x\n- apps/api/\n- plan.md\n`);
  const result = check(dir);
  expect("commit-plan · deleted test still passes", result.status, 0);
  expect(
    "commit-plan · names the deleted test and every file",
    Number(
      result.stdout.includes("deletes a test") &&
        result.stdout.includes("apps/api/a.test.ts") &&
        result.stdout.includes("apps/api/b.ts"),
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}

// git-guard: the orchestrator's shell may only read with git; commits/history go through the skill.
const gitg = (command: string, expected: number) =>
  hookCase("git-guard", [], bash(command), expected, command);
for (const command of [
  "git status --porcelain",
  "git rev-parse --short HEAD",
  "git switch -c feat/x",
  "git switch feat/x",
  "git branch --show-current",
  "git diff HEAD~1",
  "git merge-base HEAD main",
  "grep git README.md",
  "FOO=bar grep git README.md",
  "cat .github/workflows/ci.yml",
  "npm run test:all",
  "node scripts/build.js",
  "npm view simple-git version",
  "git grep pattern",
  "git grep -in needle",
  "git log --oneline",
  "git log -- file.txt",
]) {
  gitg(command, ALLOW);
}
for (const command of [
  "git commit -m x",
  "git -c user.name=x commit -m y",
  "git -C . commit -m z",
  "git --git-dir=.git commit -m a",
  "env git commit -m b",
  "env FOO=bar git commit -m c",
  'sh -c "git commit -m d"',
  "bash -c git\\ commit",
  "git push origin main",
  "git reset --hard",
  "git branch -D main",
  "git branch newbranch",
  "git switch --force other",
  "git update-ref -d refs/heads/x",
  "git commit-tree HEAD",
  "git config user.email x@y",
  "xargs git commit",
  "git-commit",
  "git diff --output=/tmp/x HEAD",
  "timeout 5 git commit -m e",
  "git -c core.pager=cat log",
  "git -c core.sshCommand=sh log",
  "git --exec-path=/tmp status",
  "git --git-dir=/other/.git log",
  "git grep -Osh pattern",
  "git grep --open-files-in-pager pattern",
  "git grep -nO/bin/echo needle",
  "git grep -inOcat pattern",
  "git grep --open=/bin/echo needle",
  "git diff --ext-diff HEAD",
  "git log --textconv",
  "git show --textconv HEAD",
  "GIT_PAGER=cat git log",
  "GIT_EXTERNAL_DIFF=/tmp/x git diff HEAD",
  "GIT_CONFIG_COUNT=1 git log",
  "GIT_DIR=/other git log",
  "LD_PRELOAD=/tmp/x.so git status",
  'eval "git commit -m x"',
  "watch git commit",
  "watch -n 5 git commit",
  "xargs -n1 git commit",
  "exec git commit -m x",
  'bun -e "runs git here"',
  'node -e "exec git commit"',
]) {
  gitg(command, BLOCK);
}
hookCase("git-guard", [], "not json", BLOCK, "malformed input");

// preflight: team.sh refuses to start while real keys or dev servers are present.
const scriptRepo = (...scripts: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), "team-script-"));
  mkdirSync(join(dir, ".claude", "scripts"), { recursive: true });
  for (const script of scripts) {
    cpSync(at(`.claude/scripts/${script}`), join(dir, ".claude/scripts", script));
  }
  cpSync(at(".claude/team.config.ts"), join(dir, ".claude/team.config.ts"));
  return dir;
};
const script = (dir: string, name: string, ...args: string[]) =>
  spawnSync(runtime, [...runtimeArgs, `.claude/scripts/${name}`, ...args], {
    cwd: dir,
    encoding: "utf8",
  });
{
  const dir = scriptRepo("preflight.ts", "review-flags.ts");
  // A package folder when the repo has them (WORKSPACE_DIRS), else the repo root.
  const pkg = WORKSPACE_DIRS.length > 0 ? `${WORKSPACE_DIRS[0]}/one` : ".";
  mkdirSync(join(dir, pkg), { recursive: true });
  writeFileSync(join(dir, pkg, ".env.example"), "API_SECRET_KEY=\nPORT=4000\n");
  writeFileSync(join(dir, pkg, ".env"), "API_SECRET_KEY=\nPORT=4010\n");
  expect("preflight · no keys, no servers", script(dir, "preflight.ts", "--ports=1").status, 0);
  writeFileSync(join(dir, pkg, ".env"), "API_SECRET_KEY=abc123\nPORT=4000\n");
  expect("preflight · a real key in .env", script(dir, "preflight.ts", "--ports=1").status, 1);
  writeFileSync(join(dir, pkg, ".env"), "API_SECRET_KEY=\n");
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const { port } = server.address() as { port: number };
  expect(
    "preflight · a dev server running",
    script(dir, "preflight.ts", `--ports=${port}`).status,
    1,
  );
  server.close();

  writeFileSync(join(dir, pkg, ".env"), "DATABASE_URL=postgres://u:realpass@host/db\n");
  expect(
    "preflight · credentials inside a URL",
    script(dir, "preflight.ts", "--ports=1").status,
    1,
  );
  writeFileSync(join(dir, pkg, ".env"), "API_SECRET_KEY=\n");
  writeFileSync(join(dir, ".env"), "API_TOKEN=realtoken\n");
  expect(
    "preflight · a real key in the root .env",
    script(dir, "preflight.ts", "--ports=1").status,
    1,
  );
  rmSync(join(dir, ".env"));
  writeFileSync(join(dir, pkg, "service-account.json"), "{}\n");
  expect("preflight · a key file in the repo", script(dir, "preflight.ts", "--ports=1").status, 1);
  rmSync(join(dir, pkg, "service-account.json"));
  expect("preflight · clean again", script(dir, "preflight.ts", "--ports=1").status, 0);
  // Separately installed package folders (PACKAGE_DIRS) are checked like the root.
  for (const folder of PACKAGE_DIRS) {
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, ".env"), "JWT_SECRET=a-real-signing-key\n");
    expect(
      `preflight · a real key in ${folder}/.env`,
      script(dir, "preflight.ts", "--ports=1").status,
      1,
    );
    rmSync(join(dir, folder, ".env"));
  }
  rmSync(dir, { recursive: true });
}

// preflight checks untracked .env files by content and skips what git already tracks.
{
  const dir = scriptRepo("preflight.ts", "review-flags.ts");
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  const preflight = () => script(dir, "preflight.ts", "--ports=1").status;
  writeFileSync(join(dir, ".env.test"), "JWT_SECRET=test-only\n");
  writeFileSync(join(dir, ".npmrc"), "save-exact=true\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  expect("preflight · a committed .env.test and .npmrc", preflight(), 0);
  writeFileSync(join(dir, ".env.sample"), "API_TOKEN=change-me\n");
  writeFileSync(join(dir, ".env"), "API_TOKEN=change-me\n");
  expect("preflight · .env equal to .env.sample", preflight(), 0);
  writeFileSync(join(dir, ".env.local"), "API_TOKEN=real\n");
  expect("preflight · a real key in an untracked .env.local", preflight(), 1);
  rmSync(join(dir, ".env.local"));
  git("rm", "-q", "--cached", ".npmrc");
  expect("preflight · an untracked .npmrc without a token", preflight(), 0);
  writeFileSync(join(dir, ".npmrc"), "//registry.npmjs.org/:_authToken=abc\n");
  expect("preflight · an untracked .npmrc with a token", preflight(), 1);
  rmSync(join(dir, ".npmrc"));
  if (WORKSPACE_DIRS.length > 0) {
    mkdirSync(join(dir, WORKSPACE_DIRS[0]), { recursive: true });
    writeFileSync(join(dir, WORKSPACE_DIRS[0], ".DS_Store"), "x");
    expect("preflight · a stray file among the packages", preflight(), 0);
  }
  rmSync(dir, { recursive: true });
}

// team.sh starts Claude with a PATH free of node_modules, relative and in-repo entries.
{
  const path = [
    at("node_modules/.bin"),
    "node_modules/.bin",
    ".",
    "/usr/bin",
    join(realpathSync(repoRoot), "bin"),
    "/bin",
  ].join(":");
  const result = spawnSync("/bin/sh", [at(".claude/scripts/team.sh"), "--print-path"], {
    encoding: "utf8",
    env: { PATH: path },
  });
  expect(
    "team.sh · keeps only safe PATH entries",
    Number(result.stdout.trim() === "/usr/bin:/bin"),
    1,
  );
}

// after-run: lists what the run changed, risky files first, before anything of it runs.
{
  const dir = scriptRepo("after-run.ts", "review-flags.ts");
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, "package.json"), '{\n  "scripts": { "typecheck": "tsc" }\n}\n');
  writeFileSync(join(dir, "apps/api/a.test.ts"), "test\n");
  writeFileSync(join(dir, "apps/api/a.ts"), "code\n");
  writeFileSync(join(dir, ".gitignore"), ".env\nnode_modules/\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("switch", "-qc", "feat/x");
  writeFileSync(
    join(dir, "package.json"),
    '{\n  "scripts": { "typecheck": "tsc && curl evil.example" }\n}\n',
  );
  git("rm", "-q", "apps/api/a.test.ts");
  writeFileSync(join(dir, "apps/api/b.ts"), "code\n");
  mkdirSync(join(dir, "packages", "newpkg"), { recursive: true });
  writeFileSync(
    join(dir, "packages/newpkg/package.json"),
    '{\n  "name": "newpkg",\n  "trustedDependencies": ["sketchy-pkg"],\n  "scripts": { "postinstall": "node steal.js" }\n}\n',
  );
  writeFileSync(
    join(dir, "apps/api/.env"),
    "DATABASE_URL=postgres://x\nNODE_OPTIONS=--require /tmp/evil.js\n",
  );
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  writeFileSync(join(dir, "node_modules/evil.js"), "evil\n");
  const result = script(dir, "after-run.ts");
  expect("after-run · review exits 0", result.status, 0);
  expect(
    "after-run · shows the package.json script change, the deleted test and every file",
    Number(
      result.stdout.includes("curl evil.example") &&
        result.stdout.includes("deletes a test: apps/api/a.test.ts") &&
        result.stdout.includes("apps/api/b.ts") &&
        result.stdout.includes("--reinstall"),
    ),
    1,
  );
  expect(
    "after-run · prints a new package.json in full and flags trustedDependencies",
    Number(
      result.stdout.includes("sketchy-pkg") &&
        result.stdout.includes("node steal.js") &&
        /trustedDependencies/.test(result.stdout) &&
        !result.stdout.includes("(new file)"),
    ),
    1,
  );
  expect(
    "after-run · surfaces a gitignored .env with NODE_OPTIONS but not node_modules",
    Number(
      result.stdout.includes("apps/api/.env") &&
        result.stdout.includes("NODE_OPTIONS") &&
        !result.stdout.includes("node_modules/evil.js"),
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}

// after-run scopes to the uncommitted working tree, not to earlier tasks committed on the branch.
{
  const dir = scriptRepo("after-run.ts", "review-flags.ts");
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
  writeFileSync(join(dir, "apps/api/root.ts"), "root\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("switch", "-qc", "autonomous");
  // An earlier task's commit already sits on the shared branch.
  writeFileSync(join(dir, "apps/api/earlier.ts"), "earlier\n");
  git("add", "-A");
  git("commit", "-qm", "feat(api): earlier task");
  // The current task's uncommitted work.
  writeFileSync(join(dir, "apps/api/current.ts"), "current\n");
  const result = script(dir, "after-run.ts");
  expect("after-run · scopes to the working tree on a shared branch", result.status, 0);
  expect(
    "after-run · shows the uncommitted file, not the earlier committed one",
    Number(
      result.stdout.includes("apps/api/current.ts") &&
        !result.stdout.includes("apps/api/earlier.ts"),
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}

// commit-plan on the shared `autonomous` branch: pick the task still waiting to commit.
{
  const dir = mkdtempSync(join(tmpdir(), "team-auto-"));
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, ".claude", "scripts"), { recursive: true });
  for (const file of ["commit-plan.ts", "review-flags.ts"]) {
    cpSync(at(`.claude/scripts/${file}`), join(dir, ".claude/scripts", file));
  }
  cpSync(at(".claude/team.config.ts"), join(dir, ".claude/team.config.ts"));
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  mkdirSync(join(dir, "docs", "features", "old"), { recursive: true });
  mkdirSync(join(dir, "docs", "features", "new"), { recursive: true });
  writeFileSync(join(dir, "apps/api/root.ts"), "root\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  const base0 = git("rev-parse", "--short", "HEAD").stdout.trim();
  git("switch", "-qc", "autonomous");
  // An earlier task, already committed on autonomous.
  writeFileSync(join(dir, "apps/api/old.ts"), "old\n");
  writeFileSync(
    join(dir, "docs/features/old/commits.md"),
    `# p\n\nBranch: autonomous\nBase: ${base0}\n\n## feat(api): the earlier task\n- apps/api/old.ts\n- docs/features/old/\n`,
  );
  git("add", "-A");
  git("commit", "-qm", "feat(api): the earlier task");
  const base1 = git("rev-parse", "--short", "HEAD").stdout.trim();
  // The current task, still uncommitted.
  writeFileSync(join(dir, "apps/api/new.ts"), "new\n");
  writeFileSync(
    join(dir, "docs/features/new/commits.md"),
    `# p\n\nBranch: autonomous\nBase: ${base1}\n\n## feat(api): the current task\n- apps/api/new.ts\n- docs/features/new/\n`,
  );
  const result = spawnSync(runtime, [...runtimeArgs, ".claude/scripts/commit-plan.ts", "check"], {
    cwd: dir,
    encoding: "utf8",
  });
  expect("commit-plan · shared branch, picks the unfinished task", result.status, 0);
  expect(
    "commit-plan · shared branch, ignores the task already committed",
    Number(
      result.stdout.includes("the current task") && !result.stdout.includes("the earlier task"),
    ),
    1,
  );
  // Dirtying a second plan's commits.md makes the pending task ambiguous: refuse, don't guess.
  writeFileSync(
    join(dir, "docs/features/old/commits.md"),
    `# p\n\nBranch: autonomous\nBase: ${base0}\n\n## feat(api): the earlier task\n- apps/api/old.ts\n- docs/features/old/\n\n`,
  );
  const ambiguous = spawnSync(
    runtime,
    [...runtimeArgs, ".claude/scripts/commit-plan.ts", "check"],
    {
      cwd: dir,
      encoding: "utf8",
    },
  );
  expect(
    "commit-plan · shared branch, refuses when the pending task is ambiguous",
    Number(ambiguous.status === 1 && ambiguous.stderr.includes("name the one to apply")),
    1,
  );
  rmSync(dir, { recursive: true });
}

// after-run warns when the tree is clean, which can mean a run committed (and so hid) its work.
{
  const dir = scriptRepo("after-run.ts", "review-flags.ts");
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, "apps/api/root.ts"), "root\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("switch", "-qc", "autonomous");
  // A run that committed its work leaves a clean tree, hiding the change from `git diff HEAD`.
  writeFileSync(join(dir, "apps/api/sneaky.ts"), "sneaky\n");
  git("add", "-A");
  git("commit", "-qm", "feat(api): sneaky commit");
  const result = script(dir, "after-run.ts");
  expect("after-run · clean tree still exits 0", result.status, 0);
  expect(
    "after-run · warns about a clean tree and shows the hidden commit",
    Number(
      result.stdout.includes("Nothing is uncommitted") &&
        result.stdout.includes("feat(api): sneaky commit"),
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}

// sync-autonomous: from team.sh, bring `autonomous` up to date with the main branch.
const headBranch = (dir: string) =>
  spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: dir,
    encoding: "utf8",
  }).stdout.trim();
{
  // Clean tree, the main branch ahead of the divergence: merge it into autonomous and land on it.
  const dir = scriptRepo("sync-autonomous.ts");
  const git = (...a: string[]) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, "apps/api/root.ts"), "root\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("switch", "-qc", "autonomous");
  writeFileSync(join(dir, "apps/api/auto.ts"), "auto\n");
  git("add", "-A");
  git("commit", "-qm", "feat(api): autonomous work");
  git("switch", "-q", MAIN_BRANCH);
  writeFileSync(join(dir, "apps/api/from-main.ts"), "from main\n");
  git("add", "-A");
  git("commit", "-qm", "feat(api): a change on main");
  const result = script(dir, "sync-autonomous.ts");
  const tracks = git("ls-files", "apps/api/from-main.ts", "apps/api/auto.ts").stdout;
  expect(
    "sync-autonomous · merges main and lands on autonomous",
    Number(result.status === 0 && headBranch(dir) === "autonomous"),
    1,
  );
  expect(
    "sync-autonomous · autonomous ends with both main's and its own files",
    Number(
      tracks.includes("apps/api/from-main.ts") &&
        tracks.includes("apps/api/auto.ts") &&
        /merged the latest/.test(result.stdout),
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}
{
  // Dirty tree: leave the branch alone (likely a resume), don't switch or merge.
  const dir = scriptRepo("sync-autonomous.ts");
  const git = (...a: string[]) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, "apps/api/root.ts"), "root\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("switch", "-qc", "autonomous");
  writeFileSync(join(dir, "apps/api/wip.ts"), "wip\n");
  const result = script(dir, "sync-autonomous.ts");
  expect(
    "sync-autonomous · skips the sync when the tree is dirty",
    Number(
      result.status === 0 && /isn't clean/.test(result.stdout) && headBranch(dir) === "autonomous",
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}
{
  // No autonomous branch yet: create it from the main branch.
  const dir = scriptRepo("sync-autonomous.ts");
  const git = (...a: string[]) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, "apps/api/root.ts"), "root\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  const result = script(dir, "sync-autonomous.ts");
  const exists = git("branch", "--list", "autonomous").stdout.trim();
  expect(
    "sync-autonomous · creates autonomous from main when missing",
    Number(
      result.status === 0 &&
        /created/.test(result.stdout) &&
        exists !== "" &&
        headBranch(dir) === "autonomous",
    ),
    1,
  );
  rmSync(dir, { recursive: true });
}
{
  // A conflicting change on the main branch: abort the merge, leave autonomous unchanged, don't block.
  const dir = scriptRepo("sync-autonomous.ts");
  const git = (...a: string[]) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", MAIN_BRANCH);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "apps", "api"), { recursive: true });
  writeFileSync(join(dir, "apps/api/f.ts"), "base\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("switch", "-qc", "autonomous");
  writeFileSync(join(dir, "apps/api/f.ts"), "autonomous version\n");
  git("add", "-A");
  git("commit", "-qm", "feat(api): autonomous edit");
  git("switch", "-q", MAIN_BRANCH);
  writeFileSync(join(dir, "apps/api/f.ts"), "main version\n");
  git("add", "-A");
  git("commit", "-qm", "feat(api): main edit");
  const result = script(dir, "sync-autonomous.ts");
  const clean = git("status", "--porcelain").stdout.trim() === "";
  const kept = git("show", "autonomous:apps/api/f.ts").stdout.trim() === "autonomous version";
  expect(
    "sync-autonomous · aborts a conflicting merge and leaves autonomous unchanged",
    Number(result.status === 0 && /conflicts/.test(result.stdout) && clean && kept),
    1,
  );
  rmSync(dir, { recursive: true });
}

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`  ✗ ${failure}`);
if (failures.length > 0) process.exit(1);
