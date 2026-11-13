// Shared by commit-plan.ts and after-run.ts: which changed files the owner should read before
// anything from an autonomous run is committed or run on their machine.
import { basename } from "node:path";
import { CODE_DIRS, LOCKFILE } from "../team.config.ts";

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Secrets and ignore rules: a commit plan must name them one by one, never cover them by a folder.
export const SECRET =
  /^\.env(\.(?!example$).+)?$|\.(pem|key|p8|p12|pfx|jks|keystore)$|^id_(rsa|ed25519|ecdsa)|^\.(npmrc|netrc)$|^(credentials|service-account)[.-].*\.json$|^(credentials|service-account)\.json$/;
const TEST_FILE = /\.(test|spec|e2e-spec)\.[cm]?[jt]sx?$/;
// They run or configure things later, outside the sandbox: package scripts, the lockfile, CI.
const RUNS_LATER = new RegExp(
  `(^|/)(package\\.json|${escapeRegex(LOCKFILE)}|tsconfig[^/]*\\.json)$|^\\.(github|gitlab-ci|circleci)`,
);
const CODE = new RegExp(`^(${CODE_DIRS.map(escapeRegex).join("|")})/`);

export const mustBeNamed = (path: string): boolean =>
  SECRET.test(basename(path)) || basename(path) === ".gitignore";

/** What to point out about one changed file; `status` is git's two-letter porcelain status. */
export const flagsFor = (path: string, status: string): string[] => {
  const flags: string[] = [];
  if (SECRET.test(basename(path))) flags.push(`${path} looks like a secret.`);
  if (status.includes("D") && TEST_FILE.test(path)) flags.push(`deletes a test: ${path}`);
  if (!CODE.test(path) || RUNS_LATER.test(path)) {
    flags.push(`runs or configures things later; read it first: ${path}`);
  }
  return flags;
};
