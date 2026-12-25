/** "stile dashboard": Shaper dashboards and an MCP server over one SQLite store, without Docker */
import { ChildProcess, spawn } from "child_process";
import { randomBytes } from "crypto";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import chalk from "chalk";
import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createIngestServer } from "@stile/ingest";
import { createMcpServer, projectScoring } from "@stile/mcp";
import { createLocalStore, readReports, summarize } from "@stile/store-local";
import { Store } from "@stile/types";
import { readEnv } from "./server";
import { shaperBinary } from "./shaper";

const DEFAULT_DB = ".stile/stile.db";
const ADMIN_EMAIL = "admin@stile.local";
const SYNC_MS = 30_000;
const STOP_MS = 10_000;
/** What Shaper is given of this process's environment: nothing that changes its settings */
const PASSED = ["PATH", "TMPDIR", "LANG", "LC_ALL", "TZ", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY"];
/** DuckDB functions that dashboard SQL may not call. The views in init.sql are not affected */
const BLOCKED = [
  "read_text",
  "read_blob",
  "read_csv",
  "read_csv_auto",
  "read_json",
  "read_json_auto",
  "read_json_objects",
  "read_ndjson",
  "read_parquet",
  "parquet_scan",
  "glob",
  "sqlite_scan",
  "sqlite_attach",
  "getenv",
];

export interface DashboardOptions {
  /** Project stores that are copied into the dashboard's store */
  db?: string[];
  port?: string;
  mcpPort?: string;
  /** Where the store, passwords, Shaper and its files are kept */
  dir?: string;
}

export const dashboardDir = (options: DashboardOptions = {}) =>
  path.resolve(options.dir || path.join(os.homedir(), ".stile", "dashboard"));

/** Creates the token and Shaper's admin password once */
export function ensureDashboardEnv(dir: string): Record<string, string> {
  const file = path.join(dir, ".env");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const lines = ["STILE_TOKEN", "SHAPER_ADMIN_PASSWORD"].map((name) => `${name}=${randomBytes(24).toString("hex")}`);
    fs.writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600, flag: "wx" });
  }
  return readEnv(file);
}

export function dashboardToken(options: DashboardOptions = {}): void {
  const file = path.join(dashboardDir(options), ".env");
  if (!fs.existsSync(file)) {
    throw new Error(`No dashboard set up in ${path.dirname(file)}. Run "stile dashboard" first.`);
  }
  console.log(readEnv(file)["STILE_TOKEN"]);
}

/** The project stores to copy: those named, or the one of the project in this folder */
export function sourceFiles(named: string[] | undefined, cwd = process.cwd()): string[] {
  if (!named?.length) {
    const file = path.join(cwd, DEFAULT_DB);
    return fs.existsSync(file) ? [file] : [];
  }
  return named.map((name) => {
    const file = path.resolve(cwd, name);
    if (!fs.existsSync(file)) throw new Error(`No database at ${file}`);
    return file;
  });
}

/** Saves the reports not yet seen. The sources are only read */
export async function syncSources(files: string[], hub: Store, seen: Set<string>): Promise<number> {
  let added = 0;
  for (const file of files) {
    try {
      for (const report of readReports(file, seen)) {
        await hub.save(report);
        seen.add(report.scan.scanId);
        added++;
      }
    } catch (error) {
      console.error(chalk.yellow(`Could not copy ${file}: ${(error as Error).message}`));
    }
  }
  return added;
}

/** A web page must not reach the MCP server, also not through a name that resolves to 127.0.0.1 */
function localOnly(request: FastifyRequest): boolean {
  const port = request.socket.localPort;
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const { host, origin } = request.headers;
  return hosts.includes(host ?? "") && (origin === undefined || hosts.some((h) => origin === `http://${h}`));
}

/** The ingester, plus read-only MCP over Streamable HTTP at /mcp */
export function createDashboardServer(store: Store, token: string): FastifyInstance {
  const server = createIngestServer({ store, tokens: [token] });
  server.route({
    method: ["GET", "POST", "DELETE"],
    url: "/mcp",
    bodyLimit: 1024 * 1024,
    onRequest: async (request: FastifyRequest, reply: FastifyReply) => {
      if (!localOnly(request)) return reply.code(403).send({ error: "Forbidden" });
      // Without sessions there is no stream to open or close
      if (request.method !== "POST") return reply.code(405).header("allow", "POST").send({ error: "Use POST" });
    },
    handler: async (request, reply) => {
      const mcp = createMcpServer(store);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      reply.hijack();
      reply.raw.on("close", () => void mcp.close());
      await mcp.connect(transport);
      await transport.handleRequest(request.raw, reply.raw, request.body);
    },
  });
  return server;
}

/** The dashboard files, from the installed package or from a release built in this repository */
function assetsDir(): string {
  const found = [
    path.join(__dirname, "../infra/dashboard"),
    path.join(__dirname, "../../../dist/release/cli/infra/dashboard"),
  ].find((dir) => fs.existsSync(path.join(dir, "init.sql")));
  if (!found) throw new Error(`The dashboard files are not built. In the Stile repository, run "npm run release:pack".`);
  return found;
}

/** Writes init.sql for this store and copies the dashboards, replacing those of an earlier version */
function writeShaperFiles(assets: string, dir: string, db: string): void {
  const sql = fs.readFileSync(path.join(assets, "init.sql"), "utf-8");
  fs.writeFileSync(path.join(dir, "init.sql"), sql.replace("{{DB}}", () => db.replace(/'/g, "''")));
  fs.mkdirSync(path.join(dir, "dashboards"), { recursive: true });
  for (const name of fs.readdirSync(assets).filter((n) => n.endsWith(".dashboard.sql"))) {
    fs.copyFileSync(path.join(assets, name), path.join(dir, "dashboards", name));
  }
}

function startShaper(binary: string, dir: string, port: number, password: string): ChildProcess {
  const env: NodeJS.ProcessEnv = {
    HOME: path.join(dir, "home"),
    SHAPER_ADMIN_EMAIL: ADMIN_EMAIL,
    SHAPER_ADMIN_PASSWORD: password,
  };
  for (const name of PASSED) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  fs.mkdirSync(path.join(dir, "home"), { recursive: true });
  const args = [
    ["--addr", `127.0.0.1:${port}`],
    ["--dir", path.join(dir, "shaper")],
    ["--init-sql-file", path.join(dir, "init.sql")],
    ["--deploy", path.join(dir, "dashboards")],
    ["--duckdb-ext-dir", path.join(dir, "duckdb", "extensions")],
    ["--duckdb-secret-dir", path.join(dir, "duckdb", "secrets")],
    ["--blocked-duckdb-functions", BLOCKED.join(",")],
    ["--log-level", "warn"],
    ["--no-snapshots"],
    ["--no-edit"],
    ["--no-public-sharing"],
    ["--no-password-protected-sharing"],
    ["--no-ingest"],
    ["--no-tasks"],
    ["--no-api-keys"],
    ["--no-duckdb-community-extensions"],
  ].flat();
  return spawn(binary, args, { cwd: dir, env, stdio: ["ignore", "inherit", "inherit"] });
}

const portNumber = (value: string, flag: string): number => {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${flag} must be a port number`);
  return port;
};

/** Fails early, as a program already on the port would look like Shaper */
const assertFree = (port: number) =>
  new Promise<void>((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", () => reject(new Error(`Port ${port} is in use; choose another with --port`)));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve()));
  });

/** Runs until Ctrl+C or until Shaper stops. Returns the exit code */
export async function runDashboard(options: DashboardOptions = {}): Promise<number> {
  const port = portNumber(options.port ?? "5454", "--port");
  const mcpPort = portNumber(options.mcpPort ?? "3002", "--mcp-port");
  const sources = sourceFiles(options.db);
  const assets = assetsDir();
  const dir = dashboardDir(options);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const values = ensureDashboardEnv(dir);
  await assertFree(port);
  const binary = await shaperBinary(dir);

  const db = path.join(dir, "stile.db");
  const hub = createLocalStore(db, { scoring: projectScoring() });
  const seen = new Set<string>();
  // A scan that is posted shows in the charts at once
  const received: Store = {
    ...hub,
    async save(report) {
      await hub.save(report);
      summarize(db);
    },
  };
  const server = createDashboardServer(received, values["STILE_TOKEN"]);
  let shaper: ChildProcess | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stopping = false;
  const kill = () => void shaper?.kill("SIGKILL");
  const stop = () => {
    // A second Ctrl+C does not wait
    if (stopping) return kill();
    stopping = true;
    // Shaper shuts down on SIGINT; it does not exit on SIGTERM
    shaper?.kill("SIGINT");
    setTimeout(kill, STOP_MS).unref();
  };
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

  try {
    const copied = await syncSources(sources, hub, seen);
    summarize(db);
    await server.listen({ port: mcpPort, host: "127.0.0.1" });
    writeShaperFiles(assets, dir, db);

    for (const signal of signals) process.on(signal, stop);
    process.on("exit", kill);
    const child = startShaper(binary, dir, port, values["SHAPER_ADMIN_PASSWORD"]);
    shaper = child;
    const exited = new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });

    const url = `http://127.0.0.1:${port}`;
    const ready = async () => {
      while (!stopping && child.exitCode === null && child.signalCode === null) {
        if (await fetch(url).then((r) => r.ok, () => false)) return true;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return false;
    };
    if (await Promise.race([ready(), exited.then(() => false)])) {
      let syncing = false;
      timer = setInterval(async () => {
        if (syncing) return;
        syncing = true;
        await syncSources(sources, hub, seen);
        syncing = false;
      }, SYNC_MS);

      const mcpUrl = `http://127.0.0.1:${mcpPort}`;
      console.log(chalk.green("\nStile dashboard is running; stop it with Ctrl+C"));
      console.log(`  Dashboards  ${url}  (user "${ADMIN_EMAIL}")`);
      console.log(`  Password    ${path.join(dir, ".env")}  (SHAPER_ADMIN_PASSWORD)`);
      console.log(`  Store       ${db}  (${copied} scan(s) copied from ${sources.length} project store(s))`);
      console.log(`\nAsk an AI assistant about the results:`);
      console.log(`  claude mcp add --transport http stile ${mcpUrl}/mcp`);
      console.log(`\nSend a project's scans here: "stile init --server ${mcpUrl}", then`);
      const flag = options.dir ? ` --dir ${dir}` : "";
      console.log(`  export STILE_TOKEN=$(stile dashboard token${flag})`);
    }

    const code = await exited;
    if (stopping) return 0;
    console.error(chalk.red(`Shaper stopped (exit code ${code}); see its messages above`));
    if (process.platform === "linux") console.error("Shaper needs glibc 2.38 or later (Ubuntu 24.04, Debian 13).");
    return 1;
  } finally {
    stopping = true;
    clearInterval(timer);
    if (shaper && shaper.exitCode === null && shaper.signalCode === null) kill();
    for (const signal of signals) process.off(signal, stop);
    process.off("exit", kill);
    await server.close();
    await hub.close?.();
  }
}
