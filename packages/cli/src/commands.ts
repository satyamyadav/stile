/** The work behind each CLI command */
import * as fs from "fs";
import * as path from "path";
import chalk from "chalk";
import { addedLines, changedFiles, createPipeline, deliver, loadConfig, scan } from "@stile/core";
import { Report } from "@stile/types";
import { createLocalStore, renderHtmlReport } from "@stile/store-local";
import { builtins, defaults } from "./builtins";
import { PLACEHOLDER_PACKAGE } from "./init";

function setUp(configPath: string) {
  return createPipeline(loadConfig(configPath, builtins, defaults), builtins);
}

function notePresetOverrides({ replacedReporters, turnedOffRules }: { replacedReporters: string[]; turnedOffRules: string[] }): void {
  if (replacedReporters.length) {
    console.error(chalk.yellow(
      `Preset reporters not used: ${replacedReporters.join(", ")}. The "reporters" in your config replace the preset's list.`
    ));
  }
  if (turnedOffRules.length) {
    console.error(chalk.yellow(`Preset rules turned off: ${turnedOffRules.join(", ")}. Your config sets them to false.`));
  }
}

const SEVERITIES = ["info", "warn", "error"];

export interface ScanFlags {
  /** A git ref to compare with, or true for uncommitted changes */
  changed?: string | boolean;
  /** Lowest severity that makes the command fail */
  failOn?: string;
  /** Print the result as JSON, and save and send nothing */
  json?: boolean;
}

function exitCode(report: Report, failOn?: string): number {
  if (report.errors.length) {
    console.error(chalk.red(`${report.errors.length} file(s) could not be read or parsed`));
  }
  const lowest = failOn === undefined ? SEVERITIES.length : SEVERITIES.indexOf(failOn);
  const failing = report.findings.filter((f) => SEVERITIES.indexOf(f.severity) >= lowest).length;
  if (failing) console.error(chalk.red(`Failed: ${failing} finding(s) at "${failOn}" or above`));
  return failing || report.errors.length ? 1 : 0;
}

/** Returns the exit code */
export async function runScan(configPath: string, flags: ScanFlags = {}): Promise<number> {
  const { changed, failOn, json } = flags;
  if (failOn !== undefined && !SEVERITIES.includes(failOn)) {
    throw new Error(`--fail-on must be one of ${SEVERITIES.join(", ")}`);
  }
  const print = process.stdout.write.bind(process.stdout);
  // Whatever a config, rule or plugin prints must not end up in the JSON
  if (json) process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;
  const pipeline = setUp(configPath);
  let only: string[] | undefined;
  if (changed !== undefined && changed !== false) {
    only = changedFiles(pipeline.config.root, changed === true ? undefined : changed);
    // A partial scan must not replace the full report, the history or what a server holds
    const printing = pipeline.reporters.filter(({ reporter }) => reporter.name === "terminal");
    pipeline.reporters = printing.length
      ? printing
      : [{ reporter: builtins.reporters["terminal"](undefined, pipeline.run), optional: false }];
  }
  if (!only) notePresetOverrides(pipeline.config);
  const report = await scan(pipeline, new Date(), { only });
  if (json && !only) {
    const result = {
      schemaVersion: 1,
      partial: false,
      scanned: report.counts.files,
      scores: report.scores,
      counts: report.counts,
      findings: report.findings,
      errors: report.errors,
    };
    print(`${JSON.stringify(result, null, 2)}\n`);
    return exitCode(report, failOn);
  }
  if (json) {
    const base = changed === true ? "HEAD" : (changed as string);
    const added = addedLines(pipeline.config.root, base);
    const result = {
      schemaVersion: 1,
      partial: true,
      base,
      scanned: report.counts.files,
      findings: report.findings.map((f) => ({ ...f, added: added(f.file, f.line) })),
      errors: report.errors,
    };
    print(`${JSON.stringify(result, null, 2)}\n`);
    return exitCode(report, failOn);
  }
  if (only && !report.counts.files && !report.errors.length) {
    console.log("No changed files to scan");
    return 0;
  }
  if (only) console.log("Changed files only: scores cover these files, and nothing was saved or sent.");
  const delivered = await deliver(pipeline, report);
  for (const { reporter, message } of delivered.filter((d) => d.skipped)) {
    console.log(`Reporter "${reporter}" not run: ${message}`);
  }
  const failures = delivered.filter((d) => !d.skipped);

  for (const { reporter, optional, message } of failures) {
    const note = optional ? " (optional)" : "";
    console.error(chalk.red(`Reporter "${reporter}" failed${note}: ${message}`));
  }
  return exitCode(report, failOn) || (failures.some((f) => !f.optional) ? 1 : 0);
}

export function runValidate(configPath: string): void {
  const { config } = setUp(configPath);
  if (config.designSystem.packages.includes(PLACEHOLDER_PACKAGE)) {
    throw new Error(
      `"designSystem.packages" still has the placeholder "${PLACEHOLDER_PACKAGE}": name your design system, or use [] if there is none`
    );
  }
  notePresetOverrides(config);
  console.log(chalk.green("Configuration is valid"));
}

export async function runReport(
  configPath: string,
  options: { output: string; days?: number }
): Promise<void> {
  const config = loadConfig(configPath, builtins, defaults);
  const storeOptions = config.reporters.find(([name]) => name === "store")?.[1];
  const { days } = options;
  if (days !== undefined && !(Number.isInteger(days) && days > 0 && days <= 36500)) {
    throw new Error("--days must be a whole number between 1 and 36500");
  }
  const file = path.resolve(config.root, storeOptions?.file ?? ".stile/stile.db");
  if (!fs.existsSync(file)) {
    throw new Error(`No local store at ${file}. Add "store" to "reporters" and run a scan first.`);
  }

  const store = createLocalStore(file, { scoring: config.scoring });
  try {
    const html = await renderHtmlReport(store, { project: config.project, days: options.days });
    const output = path.resolve(options.output);
    fs.writeFileSync(output, html);
    console.log(chalk.green(`Report written to ${output}`));
  } finally {
    await store.close?.();
  }
}
