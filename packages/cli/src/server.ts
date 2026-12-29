/** "stile server": runs ClickHouse, the ingester and Grafana with Docker Compose */
import { spawnSync } from "child_process";
import { createHash, randomBytes } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import chalk from "chalk";

const ASSETS = ["docker-compose.yml", "clickhouse", "grafana", "ingest"];
const SECRETS = ["CLICKHOUSE_PASSWORD", "GRAFANA_DB_PASSWORD", "GRAFANA_ADMIN_PASSWORD", "STILE_TOKEN"];
const PORTS = { STILE_INGEST_PORT: "3001", STILE_GRAFANA_PORT: "3000", STILE_CLICKHOUSE_PORT: "8123" };
const DESKTOP_DOCKER = "/Applications/Docker.app/Contents/Resources/bin";

export interface ServerOptions {
  /** Where the settings, passwords and compose files are kept */
  dir?: string;
}

const DEFAULT_PROJECT = "stile-server";
const defaultDir = () => path.join(os.homedir(), ".stile", "server");

export const serverDir = (options: ServerOptions = {}) =>
  path.resolve(options.dir || process.env["STILE_HOME"] || defaultDir());

/** Docker keeps containers and data by project name, so each new folder needs its own */
const projectName = (dir: string) =>
  dir === defaultDir() ? DEFAULT_PROJECT : `${DEFAULT_PROJECT}-${createHash("sha256").update(dir).digest("hex").slice(0, 8)}`;

export function readEnv(file: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of fs.readFileSync(file, "utf-8").split("\n")) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2];
  }
  return values;
}

/** Creates the passwords and token once; later runs keep them, as the databases were set up with them */
export function ensureEnv(dir: string): Record<string, string> {
  const file = path.join(dir, ".env");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const lines = [
      ...SECRETS.map((name) => `${name}=${randomBytes(24).toString("hex")}`),
      ...Object.entries(PORTS).map(([name, port]) => `${name}=${process.env[name] || port}`),
      // Kept, so that "down" finds the server without the variable
      `STILE_COMPOSE_PROJECT=${process.env["STILE_COMPOSE_PROJECT"] || projectName(path.resolve(dir))}`,
    ];
    fs.writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600, flag: "wx" });
  }
  return readEnv(file);
}

/** The compose files, from the installed package or from a release built in this repository */
function assetsDir(): string {
  const found = [path.join(__dirname, "../infra"), path.join(__dirname, "../../../dist/release/cli/infra")].find(
    (dir) => fs.existsSync(path.join(dir, "ingest/stile-ingest.js"))
  );
  if (!found) throw new Error(`The server files are not built. In the Stile repository, run "npm run server:up".`);
  return found;
}

// A .env without the name was made when every folder shared the default one
const composeProject = (values: Record<string, string>) =>
  process.env["STILE_COMPOSE_PROJECT"] || values["STILE_COMPOSE_PROJECT"] || DEFAULT_PROJECT;

/** The environment for docker, once it answers */
function dockerEnv(values: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // The saved settings win over variables left in the shell
    ...values,
  };
  // Docker Desktop on macOS does not always put its commands on the PATH
  if (fs.existsSync(DESKTOP_DOCKER)) env["PATH"] = `${env["PATH"]}${path.delimiter}${DESKTOP_DOCKER}`;

  if (spawnSync("docker", ["info"], { env, stdio: "ignore" }).status !== 0) {
    throw new Error("Docker is not available. Install Docker, start it, and try again.");
  }
  return env;
}

function compose(dir: string, args: string[], values: Record<string, string>): void {
  const env = dockerEnv(values);
  const run = spawnSync(
    "docker",
    ["compose", "-p", composeProject(values), "--project-directory", dir, "-f", path.join(dir, "docker-compose.yml"), "--profile", "ingest", ...args],
    { env, stdio: "inherit" }
  );
  if (run.status !== 0) throw new Error(`docker compose ${args[0]} failed`);
}

function existing(options: ServerOptions): { dir: string; values: Record<string, string> } {
  const dir = serverDir(options);
  if (!fs.existsSync(path.join(dir, ".env"))) throw new Error(`No server set up in ${dir}. Run "stile server up" first.`);
  return { dir, values: readEnv(path.join(dir, ".env")) };
}

export function serverUp(options: ServerOptions = {}): void {
  const assets = assetsDir();
  const dir = serverDir(options);
  const values = ensureEnv(dir);
  for (const asset of ASSETS) fs.cpSync(path.join(assets, asset), path.join(dir, asset), { recursive: true });

  console.log("Starting ClickHouse, the ingester and Grafana. The first start downloads images.");
  compose(dir, ["up", "-d", "--wait"], values);
  // "up" keeps a running ingester whose program was just replaced by an upgrade
  compose(dir, ["up", "-d", "--wait", "--force-recreate", "--no-deps", "ingest"], values);

  console.log(chalk.green("\nStile server is running"));
  console.log(`  Dashboards  http://127.0.0.1:${values["STILE_GRAFANA_PORT"]}  (user "admin")`);
  console.log(`  Ingester    http://127.0.0.1:${values["STILE_INGEST_PORT"]}`);
  console.log(`  Passwords   ${path.join(dir, ".env")}  (GRAFANA_ADMIN_PASSWORD)`);
  console.log(`\nSend a project's scans here: "stile init --server", then`);
  console.log(`  export STILE_TOKEN=$(stile server token)`);
}

export function serverDown(options: ServerOptions & { deleteData?: boolean } = {}): void {
  const { dir, values } = existing(options);
  const shared = !values["STILE_COMPOSE_PROJECT"] && dir !== defaultDir() && fs.existsSync(path.join(defaultDir(), ".env"));
  if (options.deleteData && shared) {
    throw new Error(`${dir} shares its stored data with the server in ${defaultDir()}, so it is not deleted from here.`);
  }
  if (options.deleteData) {
    // Docker calls it a success when there is nothing under the name
    const project = composeProject(values);
    const filter = `label=com.docker.compose.project=${project}`;
    const volumes = spawnSync("docker", ["volume", "ls", "-q", "--filter", filter], { env: dockerEnv(values), encoding: "utf-8" });
    if (volumes.status !== 0) throw new Error("docker volume ls failed, so nothing was deleted");
    if (!volumes.stdout.trim()) {
      throw new Error(
        `No stored data found for the Docker project "${project}", so nothing was deleted. If the server was started with STILE_COMPOSE_PROJECT, set it to the same name.`
      );
    }
  }
  compose(dir, ["down", ...(options.deleteData ? ["--volumes"] : [])], values);
}

export function serverStatus(options: ServerOptions = {}): void {
  const { dir, values } = existing(options);
  compose(dir, ["ps"], values);
}

export function serverToken(options: ServerOptions = {}): void {
  console.log(existing(options).values["STILE_TOKEN"]);
}
