// Before an autonomous run, from team.sh and outside the sandbox: bring the shared
// `autonomous` branch up to date with the main branch, so a run starts from the latest work there.
// The run itself can't do this — its sandbox denies writes to .git/objects and .git/refs.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { MAIN_BRANCH } from "../team.config.ts";

const repoRoot = join(import.meta.dirname, "..", "..");
const git = (...args: string[]) =>
  spawnSync("git", ["--literal-pathspecs", ...args], { cwd: repoRoot, encoding: "utf8" });
const stop = (message: string): never => {
  console.error(`sync-autonomous: ${message}`);
  process.exit(1);
};

const status = git("status", "--porcelain");
if (status.status !== 0) stop(`couldn't read git status: ${status.stderr.trim()}`);
// A dirty tree means a resume or in-progress work: leave the branch untouched (the /team skill
// handles that case). Sync only from a clean start, so this never disturbs uncommitted work.
if (status.stdout.trim()) {
  console.log("sync-autonomous: working tree isn't clean; leaving the branch as is for this run.");
  process.exit(0);
}

if (git("show-ref", "--verify", "--quiet", "refs/heads/autonomous").status !== 0) {
  const create = git("switch", "-c", "autonomous", MAIN_BRANCH);
  if (create.status !== 0) {
    stop(`couldn't create autonomous from ${MAIN_BRANCH}: ${create.stderr.trim()}`);
  }
  console.log(`sync-autonomous: created \`autonomous\` from \`${MAIN_BRANCH}\`.`);
  process.exit(0);
}

const switched = git("switch", "autonomous");
if (switched.status !== 0) stop(`couldn't switch to autonomous: ${switched.stderr.trim()}`);

const merge = git("merge", "--no-edit", MAIN_BRANCH);
if (merge.status !== 0) {
  // Leave the branch exactly as it was; a conflict is the owner's to resolve, not a reason to block.
  git("merge", "--abort");
  console.log(
    `⚠ sync-autonomous: merging \`${MAIN_BRANCH}\` into \`autonomous\` hit conflicts, so it was aborted\n` +
      "and the branch is unchanged. Resolve it in a normal session, then start the team session again.\n" +
      `This run continues on \`autonomous\` without the latest \`${MAIN_BRANCH}\`.`,
  );
  process.exit(0);
}
console.log(
  /Already up to date/.test(merge.stdout)
    ? `sync-autonomous: \`autonomous\` already has the latest \`${MAIN_BRANCH}\`.`
    : `sync-autonomous: merged the latest \`${MAIN_BRANCH}\` into \`autonomous\`.`,
);
