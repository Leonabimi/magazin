// After an autonomous run, before anything of it runs on the owner's machine: `review` lists what the
// run changed (risky files first, package.json diffs in full); `--reinstall` rebuilds every node_modules.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import {
  BUILD_OUTPUT,
  CHECK_COMMANDS,
  CLEAN_INSTALL,
  INSTALL_COMMAND,
  LOCKFILE,
  PACKAGE_DIRS,
  TS_RUNNER,
  WORKSPACE_DIRS,
} from "../team.config.ts";
import { flagsFor } from "./review-flags.ts";

const repoRoot = join(import.meta.dirname, "..", "..");

const git = (...args: string[]): string => {
  const result = spawnSync("git", ["--literal-pathspecs", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.trim()}`);
  return result.stdout;
};

/** node_modules can hold code the run changed without any trace in git, so it is rebuilt whole. */
const reinstall = () => {
  // The root and each separately installed package folder get their own clean install, when they
  // had node_modules (a folder never installed stays that way) and a lockfile to install from.
  const packages = [repoRoot, ...PACKAGE_DIRS.map((dir) => join(repoRoot, dir))];
  const installs = packages.filter(
    (dir) =>
      existsSync(join(dir, LOCKFILE)) && (dir === repoRoot || existsSync(join(dir, "node_modules"))),
  );
  const folders = [
    ...packages,
    ...WORKSPACE_DIRS.flatMap((group) => {
      const dir = join(repoRoot, group);
      return existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : [];
    }),
  ].map((dir) => join(dir, "node_modules"));
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  const names = installs.map((dir) => relative(repoRoot, dir) || ".").join(", ");
  console.log(
    `Removed node_modules in ${folders.length} folders; installing from ${LOCKFILE} in ${names}.`,
  );
  // No package runs an install script. A run can edit any package.json (it isn't a guarded path),
  // so its own `postinstall`/`generate` would otherwise run here outside the sandbox.
  const [command, ...args] = CLEAN_INSTALL;
  for (const dir of installs) {
    const install = spawnSync(command, args, { cwd: dir, stdio: "inherit" });
    if (install.status !== 0) process.exit(install.status ?? 1);
  }
  console.log(
    "\nnode_modules rebuilt without install scripts: none ran, including this repo's own (a" +
      "\n`postinstall` that generates code, say). Once you've read the package.json files above," +
      `\nfinish setup with \`${INSTALL_COMMAND}\` (which runs the scripts), then run` +
      `\n${CHECK_COMMANDS.map((check) => `\`${check}\``).join(", ")}.`,
  );
};

const review = () => {
  // The run never commits, so everything it changed is uncommitted: the tracked edits against
  // HEAD plus the untracked files. Every autonomous run shares the `autonomous` branch, so HEAD is
  // where this task started; a diff against the main branch would drag in earlier tasks.
  const changed = git("diff", "--name-status", "--no-renames", "HEAD")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [status, path] = line.split("\t");
      return { status, path };
    });
  for (const path of git("ls-files", "--others", "--exclude-standard")
    .split("\n")
    .filter(Boolean)) {
    changed.push({ status: "A", path });
  }
  const flags = changed.flatMap(({ path, status }) => flagsFor(path, status));
  const packageFiles = changed.filter(({ path }) => /(^|\/)package\.json$/.test(path));

  console.log(`${changed.length} uncommitted files from the run:`);
  for (const { status, path } of changed) console.log(`  ${status.padEnd(2)} ${path}`);
  // A run's work should sit here uncommitted. A clean tree can mean the run committed it instead
  // (a /team run must never commit), which `git diff HEAD` wouldn't show, so surface recent history.
  if (changed.length === 0) {
    console.log(
      "\n⚠ Nothing is uncommitted. A /team run must never commit, so an empty tree can mean the" +
        "\nrun committed its work (which this review can't show). Check recent history:",
    );
    console.log(git("log", "--oneline", "-5").trimEnd());
  }
  if (flags.length > 0) console.log(`\nRead these first:\n- ${flags.join("\n- ")}`);
  for (const { path } of packageFiles) {
    // A new file has no diff against HEAD, so show its full contents, not just "(new file)".
    const diff = git("diff", "HEAD", "--", path);
    const shown = diff.trim() ? diff : readFileSync(join(repoRoot, path), "utf8");
    console.log(`\n${path} (scripts here run with your full access):`);
    console.log(shown.trimEnd());
    if (/"trustedDependencies"/.test(shown)) {
      console.log("  ! trustedDependencies changed: those packages may run install scripts.");
    }
  }
  // Ignored files the run wrote never show in a diff but still load later (a .env with NODE_OPTIONS,
  // a dropped script), so list them, skipping build output, and read any .env in full.
  // An empty BUILD_OUTPUT skips nothing (an empty group would match, and hide, every path).
  const output = BUILD_OUTPUT.map((dir) => dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const skip = output ? new RegExp(`(^|/)(${output})(/|$)`) : /$^/;
  const dangerousEnv =
    /^\s*(NODE_OPTIONS|BUN_[A-Z_]*|LD_[A-Z_]*|DYLD_[A-Z_]+|[A-Z_]*PRELOAD|PRISMA_[A-Z_]*ENGINE[A-Z_]*|GIT_[A-Z_]+)=/m;
  const ignored = git("ls-files", "--others", "--ignored", "--exclude-standard", "--directory")
    .split("\n")
    .filter((path) => path && !skip.test(path));
  if (ignored.length > 0) {
    console.log(
      "\nIgnored files the run wrote (not in any diff; they load when you run the app or tests):",
    );
    for (const path of ignored) console.log(`  ${path}`);
    for (const path of ignored.filter((p) => /(^|\/)\.env(\.|$)/.test(p))) {
      const body = readFileSync(join(repoRoot, path), "utf8");
      console.log(`\n${path} (loaded at runtime):`);
      console.log(body.trimEnd());
      if (dangerousEnv.test(body)) {
        console.log(
          "  ! sets a code-execution env var (NODE_OPTIONS/*_PRELOAD/…): treat as hostile.",
        );
      }
    }
  }

  console.log(
    `\nnode_modules isn't tracked by git, so changes there can't be listed. Before running anything from this branch: ${TS_RUNNER.join(" ")} .claude/scripts/after-run.ts --reinstall`,
  );
};

if (process.argv.includes("--reinstall")) reinstall();
else review();
