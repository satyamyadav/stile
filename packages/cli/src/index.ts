/** @stile/cli */
import chalk from "chalk";
import { Command } from "commander";
import { runReport, runScan, runValidate } from "./commands";
import { runInit } from "./init";

const program = new Command();
program.name("stile").description("Measure design system adoption and adherence").version("0.1.0");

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
  .action((options) => guard(async () => runInit(options.path, options.designSystem))());

program.parseAsync();
