// The project-specific settings of the agent team's hooks, scripts and guard tests. Everything else
// in .claude/hooks, .claude/scripts and .claude/tests is generic. Runs can't edit this file.

/** The branch runs start from: `sync-autonomous.ts` merges it into the shared `autonomous` branch. */
export const MAIN_BRANCH = "main";

/** How the guard tests start a hook or script: Bun with `--no-env-file`, or Node 22.18+ as is. */
export const TS_RUNNER: string[] = ["node"];

/** Folders inside the repo that runs may read but never write, such as an in-repo product spec. */
export const READ_ONLY_DIRS: string[] = [];

/** Files inside the repo that runs may read but never write: the root package.json holds
 * `npm run team`, which must start only what Leon reviewed (a run could add a `preteam`). */
export const READ_ONLY_FILES: string[] = ["package.json"];

/** A design folder outside the repo that runs may read and serve, never write ("~/…"), or undefined. */
export const DESIGN_FOLDER: string | undefined = undefined;

/** The `name:` written in compose.yaml. docker-guard refuses every other Compose project. */
export const COMPOSE_PROJECT = "magazin";

/** Package scripts that wrap Compose: they would run Docker inside the sandbox, where it can't run. */
export const COMPOSE_SCRIPTS: string[] = [];

/** The read-only SQL command the database and performance roles may run; undefined if none. */
export const PSQL: string[] | undefined = undefined;

/** Ports of the owner's dev servers: the pre-flight refuses to start a run while one listens. */
export const DEV_PORTS: number[] = [5173, 4173, 3001];

/** Folders whose subfolders are packages, each with its own node_modules and .env. [] if none. */
export const WORKSPACE_DIRS: string[] = [];

/** Folders with their own package.json and lockfile, installed on their own (not workspaces). */
export const PACKAGE_DIRS: string[] = ["backend", "e2e", "desktop"];

/** Top-level folders of app code and docs; a change anywhere else is flagged for review first. */
export const CODE_DIRS: string[] = ["src", "backend", "e2e", "docs", "public"];

/** Build output and generated folders the after-run review leaves out of its list. */
export const BUILD_OUTPUT: string[] = [
  "node_modules",
  "dist",
  "coverage",
  "backend/data",
  "e2e/report",
  "e2e/desktop-shots",
  "desktop/web",
  "desktop/release",
  ".playwright-mcp",
];

/** The lockfile, and the install that rebuilds node_modules from it without running any script. */
export const LOCKFILE = "package-lock.json";
export const CLEAN_INSTALL: string[] = ["npm", "ci", "--ignore-scripts"];

/** The normal install, and the checks, as the after-run routine tells the owner to run them. */
export const INSTALL_COMMAND = "npm ci";
export const CHECK_COMMANDS: string[] = ["npm run lint:all", "npm run typecheck:all", "npm run test:all"];
