/** "stile init": writes a config that lists every setting with its default */
import * as fs from "fs";
import * as path from "path";
import chalk from "chalk";
import { DEFAULT_EXCLUDES, readManifest, readTokens, workspacePackages } from "@stile/core";
import { defaultLoaders } from "@stile/loaders";
import preset from "@stile/preset-react";
import { DEFAULT_PENALTIES, DEFAULT_WEIGHTS } from "@stile/types";
import { detectDesignSystem } from "./detect-design-system";
import { importTokens } from "./import-tokens";

const SOURCES = "{ts,tsx,js,jsx,css,scss,sass,less}";
/** Folders that rarely hold the app's own source */
const NOT_SOURCE = [
  "node_modules", "dist", "build", "out", "coverage", "public", "vendor",
  "scripts", "test", "tests", "__tests__", "__mocks__", "e2e", "cypress",
];

/** Written when no design system is found; "stile validate" rejects it */
export const PLACEHOLDER_PACKAGE = "@your-org/design-system";

const usesReact = (manifest: Record<string, any>) =>
  Boolean(manifest.dependencies?.react || manifest.peerDependencies?.react);

const posix = (from: string, to: string) => path.relative(from, to).split(path.sep).join("/");

function hasSource(folder: string): boolean {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    // Such as a folder that belongs to another user
    return false;
  }
  return entries.some((entry) =>
    entry.isDirectory()
      ? !entry.name.startsWith(".") && !NOT_SOURCE.includes(entry.name) && hasSource(path.join(folder, entry.name))
      : /\.(tsx?|jsx?|s?css|sass|less)$/.test(entry.name) && !/\.config\.|\.d\.ts$/.test(entry.name)
  );
}

/** "type" of the nearest package.json, which decides how Node reads the config */
function moduleType(folder: string): unknown {
  for (let dir = folder; ; dir = path.dirname(dir)) {
    const manifest = readManifest(dir);
    if (manifest || path.dirname(dir) === dir) return manifest?.["type"];
  }
}

/** "src" if there is one; otherwise the folders that hold source files */
function sourceGlobs(root: string): string[] {
  if (fs.existsSync(path.join(root, "src"))) return ["src/**/*"];
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const folders = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !NOT_SOURCE.includes(e.name))
    .map((e) => e.name)
    .filter((name) => hasSource(path.join(root, name)))
    .sort();
  const globs = folders.length
    ? [`${folders.length > 1 ? `{${folders.join(",")}}` : folders[0]}/**/*.${SOURCES}`]
    : [];
  if (entries.some((e) => e.isFile() && /\.(tsx|jsx)$/.test(e.name))) globs.push("*.{tsx,jsx}");
  return globs.length ? globs : ["src/**/*"];
}

const list = (values: unknown[]) => JSON.stringify(values).replace(/","/g, '", "');

/** "--server" without a value means the server that "stile server up" runs */
function httpReporter(server: string | boolean | undefined): string {
  if (!server) {
    return `// ["http", { url: "http://127.0.0.1:3001", token: process.env.STILE_TOKEN, timeout: 30000, retries: 3, backoff: 500 }],`;
  }
  const url = server === true ? "http://127.0.0.1:3001" : server;
  if (!/^https?:\/\//.test(url)) throw new Error("--server must be an http or https URL");
  // Optional, so that a scan still passes while the server is off
  return `["http", { url: ${JSON.stringify(url)}, token: process.env.STILE_TOKEN, optional: true }],`;
}

/** Uses the project's token file, or writes one from what the project declares */
function tokenFile(root: string): { file?: string; message?: string } {
  const file = path.join(root, "tokens.json");
  if (fs.existsSync(file)) {
    try {
      readTokens(file);
    } catch (error) {
      return { message: `Left tokens.json out of the config: ${(error as Error).message}` };
    }
    return { file: "./tokens.json", message: "Using the tokens.json already there." };
  }
  try {
    const found = importTokens(root);
    if (!found) return {};
    fs.writeFileSync(file, JSON.stringify(found.tokens, null, 2) + "\n", { flag: "wx" });
    return { file: "./tokens.json", message: `Created tokens.json from ${found.sources.join(", ")}. Check it over.` };
  } catch (error) {
    // The config is still worth writing
    return { message: `Could not create tokens.json: ${(error as Error).message}` };
  }
}

export function runInit(dir: string, designSystem: string[], server?: string | boolean, tokens = true): void {
  const http = httpReporter(server);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Not a folder: ${path.resolve(dir)}`);
  const target = path.join(dir, "stile.config.js");
  // Also a link that points nowhere: writing would follow it out of the project
  if (fs.lstatSync(target, { throwIfNoEntry: false })) throw new Error(`${target} already exists`);

  const root = path.resolve(dir);
  const found = workspacePackages(root);
  const manifest = found.find((entry) => entry.folder === root)?.manifest ?? {};
  const reactFolders = found.filter((entry) => usesReact(entry.manifest)).map((entry) => entry.folder);
  const react = reactFolders.length > 0;
  // A monorepo keeps its source inside its packages
  const packageGlobs = reactFolders
    .filter((folder) => folder !== root)
    .map((folder) => {
      const source = fs.existsSync(path.join(folder, "src")) ? path.join(folder, "src") : folder;
      return `${posix(root, source)}/**/*.${SOURCES}`;
    });
  // The root's own source counts if it uses React, or if no package does
  const include = [...(reactFolders.includes(root) || !react ? sourceGlobs(root) : []), ...packageGlobs];

  const exclude = [...DEFAULT_EXCLUDES, ...(react ? preset.exclude ?? [] : [])];
  const ignore = react ? preset.designSystem?.ignore ?? [] : [];
  const track = (preset.rules?.["dependency"] as { track: string[] }).track;
  const detected = designSystem.length ? undefined : detectDesignSystem(root);
  const packages = designSystem.length ? designSystem : detected?.entries ?? [PLACEHOLDER_PACKAGE];
  const token = tokens ? tokenFile(root) : {};
  const loaders = defaultLoaders.map(({ test, use }) => `    { test: ${test}, use: ${JSON.stringify(use)} },`);
  // An ES module project cannot load a CommonJS config
  const header = moduleType(root) === "module" ? "export default" : "module.exports =";

  fs.writeFileSync(
    target,
    `${header} {
  // A stable name for this codebase; scans are grouped by it
  project: ${JSON.stringify(manifest.name || path.basename(root))},

  // Presets applied underneath the settings below
  extends: ${list(react ? ["@stile/preset-react"] : [])},

  // Files to scan and to skip, as globs relative to this file
  include: ${list(include)},
  exclude: ${list(exclude)},

  designSystem: {
    // Package names, or folders in this repository such as "./src/components/ui"
    packages: ${list(packages)},
    // Imports that count neither for nor against adoption
    ignore: ${list(ignore)},
  },

  // Design token file; without one there is no token score
  ${token.file ? `tokens: ${JSON.stringify(token.file)},` : `// tokens: "./tokens.json",`}

  // Which loader reads which file; the first match wins
  loaders: [
${loaders.join("\n")}
  ],

  // Set a rule to false to turn it off; a commented rule is an example of one that is off.
  // Add severity: "info", "warn" or "error" to override it
  rules: {
    "component-usage": {},
    tokens: {},
    dependency: ${react ? `{ track: ${list(track)} }` : "false"},
    // Banned imports, props, text or plain tags
    // pattern: [{ id: "no-moment", import: "moment", message: "Use date-fns" }],
    // Old design system components still in use
    // deprecated: { OldButton: "Use Button", "Menu.Legacy": "Use Menu.Item", "Button[variant=link]": "Use Link" },
    // File placement and names
    // structure: { rules: [{ id: "hooks", files: "**/use*.ts", mustBeIn: "src/hooks" }] },
    // Icon-only design system controls with no accessible name
    // a11y: { iconOnly: { IconButton: {}, Button: { size: "icon" } } },
  },

  // Extensions that run before and after a scan
  plugins: [],

  reporters: [
    ["terminal", { maxFindings: 50 }],
    ["json", { file: "stile-report.json" }],
    ["store", { file: ".stile/stile.db" }],
    ${http}
    // Also "s3" and "kafka". "branches" limits any reporter to scans of those branches:
    // ["s3", { bucket: "stile-scans", branches: ["main"] }],
  ],

  scoring: {
    // Share of each score in the overall score
    weights: ${JSON.stringify(DEFAULT_WEIGHTS)},
    // Cost of one finding to its file, capped at 1 per file
    penalties: ${JSON.stringify(DEFAULT_PENALTIES)},
    // Replace a score with your own function of the counts
    // formulas: { adoption: (c) => c.dsUses / (c.dsUses + c.customUses) },
    // Your own scores from the findings of chosen rules; "weight" adds one to the overall score
    // "checks" scores the share of checks passed, for rules that make them
    // custom: { accessibility: { rules: ["a11y"], checks: true } },
  },
};
`
  );
  console.log(chalk.green(`Created ${target}`));
  if (detected) console.log(`${detected.reason} Check "designSystem.packages".`);
  else if (!designSystem.length) console.log(chalk.yellow(`Set "designSystem.packages" to your design system.`));
  if (token.message) console.log(token.message);
}
