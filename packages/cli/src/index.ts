/** @stile/cli */
import chalk from "chalk";
import { Command } from "commander";
import { runReport, runScan, runValidate } from "./commands";
import { runInit } from "./init";
import { serverDown, serverStatus, serverToken, serverUp } from "./server";

const program = new Command();
program.name("stile").description("Measure design system adoption and adherence").version("0.5.0");

/** Prints the message only: error objects can carry request details */
const guard = (work: () => Promise<number | void>) => async () => {
  try {
    process.exitCode = (await work()) || 0;
  } catch (error) {
    console.error(chalk.red(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  }
};

const withConfig = (command: Command) =>
  command.option("-c, --config <file>", "Configuration file", "stile.config.js");

withConfig(program.command("scan").description("Scan the project"))
  .option("--changed [ref]", "Only files changed since the ref (default: uncommitted changes)")
  .option("--json", "Print the result as JSON; nothing is saved or sent")
  .option("--fail-on <severity>", "Exit 1 on findings of this severity or above: error, warn or info")
  .action((options) => guard(() => runScan(options.config, options))());

withConfig(program.command("validate").description("Check the configuration")).action((options) =>
  guard(async () => runValidate(options.config))()
);

withConfig(program.command("report").description("Build an HTML report from the local store"))
  .option("-o, --output <file>", "Output file", "stile-report.html")
  .option("--days <days>", "Limit the trend to the last N days", Number)
  .action((options) => guard(() => runReport(options.config, options))());

program
  .command("init")
  .description("Create stile.config.js")
  .option("-p, --path <dir>", "Project folder", ".")
  .option("-d, --design-system <package...>", "Design system package names", [])
  .option("-s, --server [url]", "Also send scans to an ingester (default http://127.0.0.1:3001)")
  .option("--no-tokens", "Don't create or use tokens.json")
  .action((options) => guard(async () => runInit(options.path, options.designSystem, options.server, options.tokens))());

const server = program.command("server").description("Run ClickHouse, the ingester and Grafana with Docker");
const inDir = (command: Command) =>
  command.option("--dir <folder>", "Where settings and passwords are kept (default ~/.stile/server)");

inDir(server.command("up").description("Set up and start the server")).action((options) =>
  guard(async () => serverUp(options))()
);
inDir(server.command("down").description("Stop the server, keeping its data"))
  .option("--delete-data", "Also delete the stored scans and dashboard settings")
  .action((options) => guard(async () => serverDown(options))());
inDir(server.command("status").description("Show the server's containers")).action((options) =>
  guard(async () => serverStatus(options))()
);
inDir(server.command("token").description("Print the token that projects send with their scans")).action((options) =>
  guard(async () => serverToken(options))()
);

program
  .command("mcp")
  .description("Run the MCP server over stdio, for AI tools (same as stile-mcp)")
  .action(() => guard(async () => (await import("@stile/mcp")).serveStdio())());

const dashboard = program
  .command("dashboard")
  .description("Run local dashboards and an MCP server, without Docker (macOS and Linux)")
  .option("--db <file...>", "Project stores to show (default ./.stile/stile.db, if it exists)")
  .option("--port <port>", "Dashboard port", "5454")
  .option("--mcp-port <port>", "Port of the MCP server and ingester", "3002")
  .option("--dir <folder>", "Where the store, passwords and Shaper are kept (default ~/.stile/dashboard)")
  // Loaded here so that other commands do not load the servers
  .action((options) => guard(async () => (await import("./dashboard")).runDashboard(options))());
dashboard
  .command("token")
  .description("Print the token that projects send with their scans")
  .action((_options, command) =>
    guard(async () => (await import("./dashboard")).dashboardToken(command.optsWithGlobals()))()
  );

program.parseAsync();
