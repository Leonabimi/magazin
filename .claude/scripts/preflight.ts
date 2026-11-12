// Runs before every autonomous session (.claude/scripts/team.sh) and in /team's pre-flight: refuses
// to start while a dev server runs (it would reload the run's code as the owner) or a real key is set.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { DEV_PORTS, PACKAGE_DIRS, WORKSPACE_DIRS } from "../team.config.ts";
import { SECRET } from "./review-flags.ts";

const repoRoot = join(import.meta.dirname, "..", "..");
const KEY_NAME = /KEY|SECRET|TOKEN|PASSWORD|PRIVATE/i;
// A password embedded in a URL, e.g. postgres://user:password@host.
const URL_CREDENTIALS = /:\/\/[^:@/\s]+:[^@/\s]+@/;
const ENV_FILE = /^\.env(\..+)?$/;
const EXAMPLE = /^\.env\.(example|sample|template|dist)$/;
const NPM_TOKEN = /_auth|_password|token/i;

// Files git tracks are already in the repo for the run to read, so only untracked ones are checked.
const tracked = new Set(
  spawnSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" }).stdout?.split("\0"),
);

const readEnv = (file: string): Map<string, string> => {
  const values = new Map<string, string>();
  if (!existsSync(file)) return values;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const match = /^\s*([A-Za-z_][\w]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) values.set(match[1], match[2].replace(/^(["'])(.*)\1$/, "$2"));
  }
  return values;
};

const isFolder = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

/** The repo root and every package folder, each as [label, path]; files among them are skipped. */
const folders = (): [string, string][] => [
  [".", repoRoot],
  ...PACKAGE_DIRS.filter((dir) => isFolder(join(repoRoot, dir))).map(
    (dir): [string, string] => [dir, join(repoRoot, dir)],
  ),
  ...WORKSPACE_DIRS.flatMap((group): [string, string][] => {
    const dir = join(repoRoot, group);
    if (!isFolder(dir)) return [];
    return readdirSync(dir)
      .filter((name) => isFolder(join(dir, name)))
      .map((name) => [`${group}/${name}`, join(dir, name)]);
  }),
];

const relative = (label: string, name: string): string =>
  label === "." ? name : `${label}/${name}`;

/** Untracked files in each folder, with the folder's label. */
const untracked = (): { label: string; dir: string; name: string; path: string }[] =>
  folders().flatMap(([label, dir]) =>
    readdirSync(dir)
      .map((name) => ({ label, dir, name, path: relative(label, name) }))
      .filter(({ path }) => !tracked.has(path)),
  );

/** Settings that look like a real secret in an untracked .env file: a key-like name, or a password
 * inside a URL, with a value that differs from the example file's. */
const realKeys = (): string[] => {
  const found: string[] = [];
  for (const { dir, name, path } of untracked()) {
    if (!ENV_FILE.test(name) || EXAMPLE.test(name)) continue;
    const exampleName = readdirSync(dir).find((file) => EXAMPLE.test(file));
    const example = exampleName ? readEnv(join(dir, exampleName)) : new Map<string, string>();
    for (const [key, value] of readEnv(join(dir, name))) {
      if (value === "" || value === (example.get(key) ?? "")) continue;
      if (KEY_NAME.test(key)) found.push(`${path}: ${key}`);
      else if (URL_CREDENTIALS.test(value)) found.push(`${path}: ${key} (password in a URL)`);
    }
  }
  return found;
};

/** Untracked key files in the repo root or a package folder (node_modules is never scanned). */
const keyFiles = (): string[] =>
  untracked()
    .filter(({ dir, name }) => {
      if (!SECRET.test(name) || ENV_FILE.test(name)) return false;
      // An .npmrc is only a key file when it holds a registry token.
      return name !== ".npmrc" || NPM_TOKEN.test(readFileSync(join(dir, name), "utf8"));
    })
    .map(({ path }) => path);

const listening = (port: number, host: string): Promise<boolean> =>
  new Promise((done) => {
    const socket = connect({ port, host, timeout: 400 });
    const finish = (open: boolean) => {
      socket.destroy();
      done(open);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });

const portsArg = process.argv.find((arg) => arg.startsWith("--ports="));
const ports = portsArg ? portsArg.slice(8).split(",").map(Number) : DEV_PORTS;
const busy: number[] = [];
for (const port of ports) {
  if ((await listening(port, "127.0.0.1")) || (await listening(port, "::1"))) busy.push(port);
}
const keys = realKeys();
const files = keyFiles();

if (busy.length > 0) {
  console.error(
    `Stop your dev servers first (port ${busy.join(", ")}): they would reload the run's code with your full access. The run starts its own.`,
  );
}
if (keys.length > 0) {
  console.error(
    `Take these real secrets out of the .env files before a run (the run can read them):\n- ${keys.join("\n- ")}`,
  );
}
if (files.length > 0) {
  console.error(
    `Move these key files out of the repo before a run (the run can read them):\n- ${files.join("\n- ")}`,
  );
}
if (busy.length > 0 || keys.length > 0 || files.length > 0) process.exit(1);
console.log(
  "Pre-flight passed: no dev servers, no real secrets in .env files, no key files in the repo.",
);
