/** The work behind each CLI command */
import * as fs from "fs";
import * as path from "path";
import chalk from "chalk";
import { changedFiles, createPipeline, deliver, loadConfig, scan, workspacePackages } from "@stile/core";
import { createLocalStore, renderHtmlReport } from "@stile/store-local";
import { builtins, defaults } from "./builtins";

function setUp(configPath: string) {
  return createPipeline(loadConfig(configPath, builtins, defaults), builtins);
}

const SEVERITIES = ["info", "warn", "error"];

export interface ScanFlags {
  /** A git ref to compare with, or true for uncommitted changes */
  changed?: string | boolean;
  /** Lowest severity that makes the command fail */
  failOn?: string;
}

/** Returns the exit code */
export async function runScan(configPath: string, flags: ScanFlags = {}): Promise<number> {
  const { changed, failOn } = flags;
  if (failOn !== undefined && !SEVERITIES.includes(failOn)) {
    throw new Error(`--fail-on must be one of ${SEVERITIES.join(", ")}`);
  }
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
  const report = await scan(pipeline, new Date(), { only });
  if (only && !report.counts.files && !report.errors.length) {
    console.log("No changed files to scan");
    return 0;
  }
  if (only) console.log("Changed files only: scores cover these files, and nothing was saved or sent.");
  const failures = await deliver(pipeline, report);

  for (const { reporter, optional, message } of failures) {
    const note = optional ? " (optional)" : "";
    console.error(chalk.red(`Reporter "${reporter}" failed${note}: ${message}`));
  }
  if (report.errors.length) {
    console.error(chalk.red(`${report.errors.length} file(s) could not be read or parsed`));
  }
  const lowest = failOn === undefined ? SEVERITIES.length : SEVERITIES.indexOf(failOn);
  const failing = report.findings.filter((f) => SEVERITIES.indexOf(f.severity) >= lowest).length;
  if (failing) console.error(chalk.red(`Failed: ${failing} finding(s) at "${failOn}" or above`));
  return failing || report.errors.length || failures.some((f) => !f.optional) ? 1 : 0;
}

export function runValidate(configPath: string): void {
  setUp(configPath);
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

const usesReact = (manifest: Record<string, any>) =>
  Boolean(manifest.dependencies?.react || manifest.peerDependencies?.react);

export function runInit(dir: string, designSystem: string[]): void {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Not a folder: ${path.resolve(dir)}`);
  const target = path.join(dir, "stile.config.js");
  if (fs.existsSync(target)) throw new Error(`${target} already exists`);

  const root = path.resolve(dir);
  const packagesFound = workspacePackages(root);
  const manifest = packagesFound.find((found) => found.folder === root)?.manifest ?? {};
  const reactFolders = packagesFound.filter((found) => usesReact(found.manifest)).map((found) => found.folder);
  const react = reactFolders.length > 0;
  // The preset scans "src", which a monorepo keeps inside its packages
  const include = reactFolders.includes(root)
    ? []
    : reactFolders.map((folder) => {
        const source = fs.existsSync(path.join(folder, "src")) ? path.join(folder, "src") : folder;
        return `${path.relative(root, source).split(path.sep).join("/")}/**/*.{ts,tsx,js,jsx,css,scss,less}`;
      });
  const project = manifest.name || path.basename(path.resolve(dir));
  const packages = designSystem.length ? designSystem : ["@your-org/design-system"];
  const rules = react ? "" : `\n  rules: {\n    "component-usage": {},\n    tokens: {},\n  },`;

  // An ES module project cannot load a CommonJS config
  const header = manifest.type === "module" ? "export default" : "module.exports =";

  fs.writeFileSync(
    target,
    `${header} {
  project: ${JSON.stringify(project)},${react ? `\n  extends: ["@stile/preset-react"],` : ""}${
      include.length ? `\n  include: ${JSON.stringify(include)},` : ""
    }
  designSystem: { packages: ${JSON.stringify(packages)} },
  // tokens: "./tokens.json",${rules}
  reporters: ["terminal", "json", "store"],
};
`
  );
  console.log(chalk.green(`Created ${target}`));
  if (!designSystem.length) console.log(chalk.yellow(`Set "designSystem.packages" to your design system.`));
}
