// Claude Code PreToolUse hook (Bash) for autonomous sessions: Docker can't run in the sandbox, so
// `docker compose` runs outside it. This checks a command can't reach past the repo.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { COMPOSE_PROJECT, COMPOSE_SCRIPTS } from "../team.config.ts";
import { canonical, isGuarded, isUnder, repoRoot } from "./paths.ts";
import { pipeline } from "./shell.ts";

type HookInput = { cwd?: string; tool_input?: { command?: string } };
type Entry = Record<string, unknown>;

const PROJECT = COMPOSE_PROJECT;

// Allowlists: any flag, key or value not listed here is refused, so new Docker features stay out.
// Per subcommand, the flags allowed alone and the flags that take a value (`--flag value` or `=`).
const FLAGS: Record<string, { plain: string[]; valued: string[] }> = {
  up: {
    plain:
      "-d --detach --wait --build --no-build --force-recreate --no-recreate --remove-orphans --no-deps --quiet-pull -V --renew-anon-volumes --no-start --always-recreate-deps".split(
        " ",
      ),
    valued: ["--wait-timeout", "-t", "--timeout", "--pull"],
  },
  down: { plain: ["--remove-orphans", "-v", "--volumes"], valued: ["--rmi", "-t", "--timeout"] },
  ps: {
    plain: ["-a", "--all", "-q", "--quiet", "--services", "--no-trunc", "--orphans"],
    valued: ["--format", "--status", "--filter"],
  },
  logs: {
    plain: ["-f", "--follow", "-t", "--timestamps", "--no-color", "--no-log-prefix"],
    valued: ["-n", "--tail", "--since", "--until", "--index"],
  },
  exec: {
    plain: ["-T", "--no-TTY", "-d", "--detach"],
    valued: ["-u", "--user", "-w", "--workdir", "-e", "--env", "--index"],
  },
  config: {
    plain: ["-q", "--quiet", "--services", "--volumes", "--images", "--networks", "--profiles"],
    valued: ["--format"],
  },
  start: { plain: [], valued: [] },
  stop: { plain: [], valued: ["-t", "--timeout"] },
  restart: { plain: ["--no-deps"], valued: ["-t", "--timeout"] },
  pull: { plain: ["-q", "--quiet", "--ignore-pull-failures", "--include-deps"], valued: [] },
  images: { plain: ["-q", "--quiet"], valued: ["--format"] },
  top: { plain: [], valued: [] },
  ls: { plain: ["-a", "--all", "-q", "--quiet"], valued: ["--format", "--filter"] },
  version: { plain: ["--short"], valued: ["--format"] },
  wait: { plain: [], valued: [] },
  port: { plain: [], valued: ["--protocol", "--index"] },
};
const TOP_KEYS = new Set(["name", "services", "networks", "volumes", "secrets", "configs"]);
const SERVICE_KEYS = new Set(
  "annotations attach build cap_drop command configs container_name cpu_count cpu_percent cpu_period cpu_quota cpu_shares cpus cpuset depends_on dns dns_opt dns_search domainname entrypoint env_file environment expose extra_hosts healthcheck hostname image init labels links mac_address mem_limit mem_reservation mem_swappiness memswap_limit network_mode networks oom_score_adj pids_limit platform ports profiles pull_policy read_only restart scale secrets shm_size stdin_open stop_grace_period stop_signal tmpfs tty ulimits user volumes working_dir".split(
    " ",
  ),
);
const BUILD_KEYS = new Set(
  "context dockerfile dockerfile_inline args target labels tags pull no_cache shm_size additional_contexts network platforms".split(
    " ",
  ),
);
const MOUNT_TYPES = new Set(["bind", "volume", "tmpfs"]);
const SERVICE_NAME = /^[\w.-]+$/;

const block = (reason: string): never => {
  console.error(
    `Blocked: Docker runs outside the sandbox, so autonomous sessions may use it only within this project (${reason}). Run one plain \`docker compose <subcommand>\` per call, with flags written separately.`,
  );
  process.exit(2);
};

/** Refuses any flag the subcommand's allowlist lacks; `exec` stops checking at its service. */
const checkArgs = (subcommand: string, args: string[]) => {
  const { plain, valued } = FLAGS[subcommand];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("-")) {
      if (!SERVICE_NAME.test(arg)) block(`${arg} isn't a service name`);
      if (subcommand === "exec") return;
      continue;
    }
    const name = arg.split("=")[0];
    if (valued.includes(name)) {
      if (!arg.includes("=")) i++;
    } else if (!plain.includes(arg)) {
      block(`docker compose ${subcommand} ${arg} isn't allowed`);
    }
  }
};

const entries = (value: unknown): [string, Entry][] =>
  Object.entries((value ?? {}) as Record<string, Entry>);

const insideRepo = (path: unknown, what: string) => {
  if (typeof path !== "string" || path.includes("://")) return;
  const real = canonical(resolve(repoRoot, path));
  if (!isUnder(real, canonical(repoRoot))) block(`${what} ${path} is outside the repo`);
  if (isGuarded(real)) block(`${what} ${path} is a guarded path`);
};

const checkService = (name: string, service: Entry) => {
  const mode = String(service.network_mode ?? "");
  if (mode === "host" || mode.startsWith("container:")) block(`${name} uses network_mode ${mode}`);
  for (const mount of (service.volumes ?? []) as Entry[]) {
    if (!MOUNT_TYPES.has(String(mount.type))) block(`${name} uses a ${mount.type} mount`);
    if (mount.type !== "bind") continue;
    // A writable mount would let the container plant files the guards protect; use a volume.
    if (mount.read_only !== true) block(`${name}'s mount ${mount.source} isn't read-only`);
    if (canonical(String(mount.source)) === canonical(repoRoot)) block(`${name} mounts the repo`);
    insideRepo(mount.source, `${name}'s mount`);
  }
  for (const port of (service.ports ?? []) as Entry[]) {
    if (port.published && port.host_ip !== "127.0.0.1") {
      block(`${name} publishes port ${port.published} beyond this machine; bind it to 127.0.0.1`);
    }
  }
  for (const file of (service.env_file ?? []) as Entry[]) {
    insideRepo(file.path, `${name}'s env file`);
  }
  const build = service.build as Entry | undefined;
  if (!build) return;
  for (const key of Object.keys(build)) {
    if (!BUILD_KEYS.has(key)) block(`${name}'s build uses ${key}`);
  }
  if (build.network === "host") block(`${name}'s build uses the host network`);
  insideRepo(build.context, `${name}'s build context`);
  if (typeof build.dockerfile === "string" && build.dockerfile.startsWith("/")) {
    insideRepo(build.dockerfile, `${name}'s Dockerfile`);
  }
  for (const [, context] of Object.entries((build.additional_contexts ?? {}) as Entry)) {
    insideRepo(context, `${name}'s build context`);
  }
};

const readConfig = (cwd: string, ...options: string[]): Entry => {
  const config = spawnSync(
    "docker",
    ["compose", "config", "--format", "json", "--no-env-resolution", ...options],
    { cwd, encoding: "utf8" },
  );
  if (config.status !== 0) block(`docker compose config failed: ${config.stderr.trim()}`);
  return JSON.parse(config.stdout) as Entry;
};

/** The key allowlists, on keys as written; resolving drops some (label_file, unused models). */
const checkKeys = (compose: Entry) => {
  for (const key of Object.keys(compose)) {
    if (!TOP_KEYS.has(key) && !key.startsWith("x-")) block(`the Compose file uses ${key}`);
  }
  for (const [name, service] of entries(compose.services)) {
    for (const key of Object.keys(service)) {
      if (!SERVICE_KEYS.has(key)) block(`service ${name} uses ${key}`);
    }
  }
};

/** Paths and the name as written must be literal: a variable could expand differently in the run. */
const checkLiterals = (compose: Entry) => {
  if (compose.name !== PROJECT) block(`the project name must be written as ${PROJECT}`);
  const values: unknown[] = [];
  for (const [, service] of entries(compose.services)) {
    const build = (service.build ?? {}) as Entry;
    values.push(
      build.context,
      build.dockerfile,
      ...Object.values((build.additional_contexts ?? {}) as Entry),
    );
    for (const mount of (service.volumes ?? []) as Entry[]) values.push(mount.source);
    for (const file of (service.env_file ?? []) as Entry[]) values.push(file.path);
  }
  for (const [, volume] of entries(compose.volumes)) {
    values.push(volume.name, (volume.driver_opts as Entry | undefined)?.device);
  }
  for (const [, source] of [...entries(compose.secrets), ...entries(compose.configs)]) {
    values.push(source.file);
  }
  const variable = values.find((value) => typeof value === "string" && value.includes("$"));
  if (variable) block(`${variable} uses a variable; write the path out`);
};

/** Reads the project's effective Compose setup and refuses anything that reaches the host. */
const checkCompose = (cwd: string) => {
  const written = readConfig(cwd, "--no-interpolate");
  checkKeys(written);
  checkLiterals(written);
  const compose = readConfig(cwd);
  if (compose.name !== PROJECT) block(`the project is ${compose.name}, not ${PROJECT}`);
  checkKeys(compose);

  for (const [name, service] of entries(compose.services)) checkService(name, service);
  for (const [name, network] of entries(compose.networks)) {
    const driver = network.driver ?? "bridge";
    if (
      network.external ||
      driver !== "bridge" ||
      !String(network.name).startsWith(`${PROJECT}_`)
    ) {
      block(`network ${name} isn't one of this project's bridge networks`);
    }
  }
  for (const [name, volume] of entries(compose.volumes)) {
    const driver = volume.driver ?? "local";
    if (volume.external || driver !== "local" || !String(volume.name).startsWith(`${PROJECT}_`)) {
      block(`volume ${name} isn't one of this project's local volumes`);
    }
    insideRepo((volume.driver_opts as Entry | undefined)?.device, `volume ${name}`);
  }
  for (const [name, source] of [...entries(compose.secrets), ...entries(compose.configs)]) {
    if (source.external || source.environment) block(`${name} comes from outside the repo`);
    insideRepo(source.file, `${name}'s file`);
  }
};

// Commands that run the next word as a command, so `env docker …` still counts as docker.
const WRAPPERS = new Set(
  "env command exec nohup time sudo xargs nice timeout caffeinate bash sh zsh".split(" "),
);
const isDocker = (word: string): boolean =>
  ["docker", "docker-compose"].includes(basename(word).toLowerCase());

const check = (input: HookInput) => {
  const command = (input.tool_input?.command ?? "").trim();
  // Quotes and backslashes are dropped first, so `"docker"` or `doc""ker` can't slip past.
  const plain = command.replace(/["'\\]/g, "");
  // These scripts would run Docker inside the sandbox (and Bun would load .env files for them),
  // so the run calls Compose itself.
  const script = COMPOSE_SCRIPTS.find((name) =>
    new RegExp(
      `\\b(bun|npm|pnpm|yarn)\\s+(run\\s+)?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`,
    ).test(plain),
  );
  if (script) {
    block(`use \`docker compose up -d --wait\` or \`docker compose down\` instead of ${script}`);
  }
  if (!/docker/i.test(plain)) return;
  const segments =
    pipeline(command) ?? block("a command that mentions docker must be plain words, quotes and |");
  const runsDocker = segments.some(
    (words) =>
      isDocker(words[0]) ||
      ((WRAPPERS.has(basename(words[0])) || words[0].includes("=")) && words.some(isDocker)),
  );
  if (!runsDocker) return;
  const [docker, compose, subcommand = "", ...args] = segments.length === 1 ? segments[0] : [];
  if (docker !== "docker" || compose !== "compose") {
    block("only a plain docker compose command, with no other shell syntax");
  }
  if (!Object.hasOwn(FLAGS, subcommand)) block(`docker compose ${subcommand} isn't allowed`);
  checkArgs(subcommand, args);
  checkCompose(resolve(input.cwd ?? repoRoot));
};

try {
  check(JSON.parse(readFileSync(0, "utf8")) as HookInput);
} catch (error) {
  block(`the check failed: ${error instanceof Error ? error.message : String(error)}`);
}
