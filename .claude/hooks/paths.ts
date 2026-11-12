// Shared by the path-checking hooks: resolves every symlink in a path, even one that doesn't exist
// yet, so a link inside the repo can't make a path outside it (or a guarded one) pass a check.
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DESIGN_FOLDER, READ_ONLY_DIRS, READ_ONLY_FILES } from "../team.config.ts";

const MAX_LINKS = 40;

const exists = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

/** The path with every link resolved; throws when it can't be resolved (callers then block). */
export const realPath = (path: string, links = 0): string => {
  const missing: string[] = [];
  let existing = path;
  while (!exists(existing) && dirname(existing) !== existing) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  try {
    return join(realpathSync.native(existing), ...missing);
  } catch (error) {
    // A link to a missing target: follow it by hand, since writing through it creates the target.
    if (links >= MAX_LINKS) throw error;
    const target = resolve(dirname(existing), readlinkSync(existing));
    return realPath(join(target, ...missing), links + 1);
  }
};

/** Resolved and lowercased, since macOS paths are compared without regard to case. */
export const canonical = (path: string): string => realPath(path).toLowerCase();

/** Whether a canonical path is the folder or inside it. */
export const isUnder = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(`${folder}${sep}`);

export const repoRoot = join(import.meta.dirname, "..", "..");

/** The design folder from team.config.ts with `~` expanded, or undefined when there is none. */
export const designFolder = DESIGN_FOLDER?.replace(/^~(?=\/|$)/, homedir());

// Files that run or steer sessions later, outside the sandbox: Claude's instructions and skills,
// git hooks and their config, package-manager, shell and editor config. Matched on lowercased names.
const GUARDED_FOLDERS = new Set([".claude", ".agents", ".git", ".husky", ".vscode", ".idea"]);
const GUARDED_FILES = [
  /^claude(\.local)?\.md$/,
  /^\.mcp\.json$/,
  /^\.?lefthook(-local)?\.(ya?ml|toml|json|jsonc)$/,
  /^(\.commitlintrc.*|commitlint\.config\..+)$/,
  /^(\.lintstagedrc.*|lint-staged\.config\..+)$/,
  /^\.pre-commit-config\.ya?ml$/,
  /^\.simple-git-hooks\..+$/,
  /^(\.huskyrc(\..+)?|husky\.config\..+)$/,
  /^bunfig\.toml$/,
  /^\.npmrc$/,
  /^\.yarnrc(\.ya?ml)?$/,
  /^\.pnpmfile\.[cm]?js$/,
  /^\.envrc$/,
  /^\.?mise(\.local)?\.toml$/,
  /^\.gitmodules$/,
];

/** Whether a canonical path inside the repo is one an autonomous run must never write. */
export const isGuarded = (path: string): boolean => {
  const root = canonical(repoRoot);
  if (!isUnder(path, root)) return false;
  if (READ_ONLY_DIRS.some((dir) => isUnder(path, canonical(join(repoRoot, dir))))) return true;
  if (READ_ONLY_FILES.some((file) => path === canonical(join(repoRoot, file)))) return true;
  const parts = path.slice(root.length + 1).split(sep);
  const name = parts.at(-1) ?? "";
  return (
    parts.some((part) => GUARDED_FOLDERS.has(part)) || GUARDED_FILES.some((file) => file.test(name))
  );
};
