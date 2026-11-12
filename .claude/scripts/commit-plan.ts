// Applies a task's commit plan (docs/features/<task>/commits.md) for the commit skill: `check`
// compares it with `git status` and lists every file, `run` stages and commits each planned commit.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { TS_RUNNER } from "../team.config.ts";
import { flagsFor, mustBeNamed } from "./review-flags.ts";

type Commit = { message: string; body: string[]; paths: string[] };
type Plan = { file: string; branch: string; base?: string; commits: Commit[] };
type Change = { path: string; status: string };

const repoRoot = join(import.meta.dirname, "..", "..");
const featuresDir = join(repoRoot, "docs", "features");
const SHA = /^[0-9a-f]{7,40}$/;
const git = (...args: string[]): string => {
  const result = spawnSync("git", ["--literal-pathspecs", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.trim()}`);
  return result.stdout;
};

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const parsePlan = (file: string): Plan => {
  const plan: Plan = { file, branch: "", commits: [] };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const text = line.trim();
    const current = plan.commits.at(-1);
    if (text.startsWith("Branch:")) plan.branch = text.slice(7).replaceAll("`", "").trim();
    else if (text.startsWith("Base:")) plan.base = text.slice(5).replaceAll("`", "").trim();
    else if (text.startsWith("## "))
      plan.commits.push({ message: text.slice(3), body: [], paths: [] });
    else if (current && text.startsWith("- "))
      current.paths.push(text.slice(2).replaceAll("`", ""));
    else if (current && text) current.body.push(text);
  }
  return plan;
};

/** The plan named on the command line, or the current branch's plan still waiting to commit. */
const findPlan = (branch: string, named?: string): Plan => {
  if (named) return parsePlan(resolve(repoRoot, named));
  const forBranch = (existsSync(featuresDir) ? readdirSync(featuresDir) : [])
    .map((task) => join(featuresDir, task, "commits.md"))
    .filter((file) => existsSync(file))
    .map(parsePlan)
    .filter((plan) => plan.branch === branch);
  if (forBranch.length === 0) fail(`No docs/features/*/commits.md has Branch: ${branch}.`);
  if (forBranch.length === 1) return forBranch[0];
  // Several tasks share the one `autonomous` branch. The plan to apply is the task not yet
  // committed: its own commits.md is still uncommitted. This reads git's tracked state, never the
  // run-written commit subjects, so a run can't disguise which plan is pending without a change
  // the owner would see in the review. More than one pending plan, or none, is refused, not guessed.
  const dirty = new Set(changes().map((change) => change.path));
  const names = forBranch.map((plan) => relative(repoRoot, plan.file)).join(", ");
  const pending = forBranch.filter((plan) => dirty.has(relative(repoRoot, plan.file)));
  if (pending.length === 1) return pending[0];
  return fail(
    pending.length === 0
      ? `Every plan for ${branch} is already committed; name the one to apply: ${names}.`
      : `${pending.length} plans for ${branch} are uncommitted; name the one to apply: ${names}.`,
  );
};

/** `Branch:` and `Base:` reach git, so they must be a real branch name and a commit SHA. */
const validate = (plan: Plan) => {
  const branchOk =
    !plan.branch.startsWith("-") &&
    spawnSync("git", ["check-ref-format", "--branch", plan.branch], { cwd: repoRoot }).status === 0;
  if (!branchOk) fail(`Branch: ${plan.branch} isn't a valid branch name.`);
  if (plan.base !== undefined && !SHA.test(plan.base)) {
    fail(`Base: ${plan.base} must be a commit SHA (7 to 40 hex characters).`);
  }
};

/** Every changed path with its status, both sides of a rename included, from the repo root. */
const changes = (): Change[] => {
  const fields = git("status", "--porcelain=v1", "-z", "-uall").split("\0").filter(Boolean);
  const result: Change[] = [];
  for (let i = 0; i < fields.length; i++) {
    const status = fields[i].slice(0, 2);
    result.push({ path: fields[i].slice(3), status });
    // A rename or copy is followed by the path it came from.
    if (/[RC]/.test(status)) result.push({ path: fields[++i], status: "D " });
  }
  return result;
};

const covers = (spec: string, path: string): boolean =>
  path === spec || path.startsWith(spec.endsWith("/") ? spec : `${spec}/`);

const review = (plan: Plan, branch: string, changed: Change[]) => {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (plan.branch !== branch) problems.push(`The plan is for ${plan.branch}, not ${branch}.`);
  if (plan.commits.length === 0) problems.push("The plan has no commits.");
  for (const commit of plan.commits) {
    if (commit.paths.length === 0) problems.push(`"${commit.message}" lists no paths.`);
    for (const spec of commit.paths) {
      if (!changed.some(({ path }) => covers(spec, path))) {
        problems.push(`"${commit.message}" lists ${spec}, which has no changes.`);
      }
    }
  }
  for (const { path, status } of changed) {
    const owners = plan.commits.filter((commit) => commit.paths.some((spec) => covers(spec, path)));
    if (owners.length === 0) problems.push(`${path} is changed but in no commit.`);
    if (owners.length > 1) problems.push(`${path} is in ${owners.length} commits.`);
    const named = owners.some((commit) => commit.paths.includes(path));
    if (mustBeNamed(path) && !named)
      problems.push(`${path} must be listed by name, not by folder.`);
    warnings.push(...flagsFor(path, status));
  }
  return { problems, warnings };
};

const [command, named] = process.argv.slice(2);
if (command !== "check" && command !== "run") {
  fail(
    `Usage: ${TS_RUNNER.join(" ")} .claude/scripts/commit-plan.ts check|run [docs/features/<task>/commits.md]`,
  );
}

const branch = git("branch", "--show-current").trim();
const fullPlan = findPlan(branch, named);
validate(fullPlan);
// `--end-of-options` keeps a revision from ever being read as an option.
const range = fullPlan.base
  ? ["--end-of-options", `${fullPlan.base}..HEAD`]
  : [`-${fullPlan.commits.length}`];
// After a failed run, the commits already made are skipped, so `run` can simply be repeated.
const made = new Set(fullPlan.base ? git("log", "--format=%s", ...range).split("\n") : []);
const plan = {
  ...fullPlan,
  commits: fullPlan.commits.filter((commit) => !made.has(commit.message)),
};
const planName = relative(repoRoot, plan.file);

if (fullPlan.commits.length > 0 && plan.commits.length === 0) {
  console.log(`${planName}: every planned commit is already made.`);
  process.exit(0);
}
const changed = changes();
const { problems, warnings } = review(plan, branch, changed);
if (problems.length > 0) fail(`${planName} doesn't match the changes:\n- ${problems.join("\n- ")}`);

const count = plan.commits.length;
console.log(
  `${planName}: ${count} commit${count === 1 ? "" : "s"} cover every change on ${branch}.`,
);
for (const [index, commit] of plan.commits.entries()) {
  console.log(`\n${index + 1}. ${commit.message}`);
  for (const { path, status } of changed) {
    if (commit.paths.some((spec) => covers(spec, path))) console.log(`   ${status} ${path}`);
  }
}
if (warnings.length > 0) console.log(`\nLook at these first:\n- ${warnings.join("\n- ")}`);
if (command === "check") process.exit(0);

// Unstage everything first, so each commit holds only the paths the plan gives it.
git("restore", "--staged", "--", ".");
for (const [index, commit] of plan.commits.entries()) {
  git("add", "-A", "--", ...commit.paths);
  const message = [
    "-m",
    commit.message,
    ...(commit.body.length > 0 ? ["-m", commit.body.join("\n")] : []),
  ];
  const result = spawnSync("git", ["commit", ...message], { cwd: repoRoot, stdio: "inherit" });
  if (result.status !== 0) {
    fail(
      `Commit ${index + 1} of ${plan.commits.length} ("${commit.message}") failed; fix it and run again.`,
    );
  }
}
console.log(git("log", "--oneline", ...range));
