/** Loading and validating stile.config.js (TRD section 5). */
import * as fs from "fs";
import * as path from "path";
import { DesignSystem, RuleOptions, ScoringConfig, StileConfig, SCORE_NAME } from "@stile/types";
import { Builtins, loadModule, resolveExtension } from "./extensions";
import { readAliases, readPackageAliases } from "./aliases";
import { readTokens } from "./tokens";

export const DEFAULT_EXCLUDES = ["**/node_modules/**", "**/dist/**", "**/build/**"];

export interface ResolvedConfig {
  project: string;
  root: string;
  include: string[];
  exclude: string[];
  designSystem: DesignSystem;
  loaders: Array<{ test: RegExp; use: string }>;
  rules: Record<string, Exclude<RuleOptions, false>>;
  plugins: Array<[string, any]>;
  reporters: Array<[string, any]>;
  /** Reporters of the presets that the project's own list leaves out */
  replacedReporters: string[];
  /** Rules the presets turn on that the project's config sets to false */
  turnedOffRules: string[];
  scoring: ScoringConfig;
}

const KEYS = [
  "project", "extends", "include", "exclude", "designSystem", "tokens",
  "loaders", "rules", "plugins", "reporters", "scoring",
];

/** Later values win; rules, design system and scoring merge by key */
function merge(base: Partial<StileConfig>, next: Partial<StileConfig>): Partial<StileConfig> {
  return {
    ...base,
    ...next,
    exclude: [...(base.exclude ?? []), ...(next.exclude ?? [])],
    designSystem: { ...base.designSystem, ...next.designSystem },
    loaders: [...(next.loaders ?? []), ...(base.loaders ?? [])],
    rules: { ...base.rules, ...next.rules },
    scoring: { ...base.scoring, ...next.scoring },
  };
}

function expand(config: Partial<StileConfig>, builtins: Builtins, root: string, seen: string[] = []): Partial<StileConfig> {
  let result: Partial<StileConfig> = {};
  for (const entry of config.extends ?? []) {
    if (typeof entry !== "string") {
      result = merge(result, expand(entry, builtins, root, seen));
      continue;
    }
    if (seen.includes(entry)) throw new Error(`Circular "extends": ${[...seen, entry].join(" -> ")}`);
    const preset = resolveExtension("preset", entry, builtins.presets, root) as Partial<StileConfig>;
    result = merge(result, expand(preset, builtins, root, [...seen, entry]));
  }
  return merge(result, config);
}

const isStringList = (value: unknown) => Array.isArray(value) && value.every((v) => typeof v === "string");

function validate(config: Partial<StileConfig>): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(config)) {
    if (!KEYS.includes(key)) problems.push(`Unknown setting "${key}"`);
  }
  if (typeof config.project !== "string" || !config.project.trim()) {
    problems.push(`"project" is required: a stable name for this codebase`);
  }
  for (const key of ["include", "exclude"] as const) {
    if (config[key] !== undefined && !isStringList(config[key])) problems.push(`"${key}" must be a list of globs`);
  }
  for (const key of ["packages", "ignore"] as const) {
    const value = config.designSystem?.[key];
    if (value !== undefined && !isStringList(value)) problems.push(`"designSystem.${key}" must be a list of package names${key === "packages" ? " or paths" : ""}`);
  }
  for (const loader of config.loaders ?? []) {
    if (!(loader?.test instanceof RegExp) || typeof loader.use !== "string") {
      problems.push(`Each loader needs a RegExp "test" and a string "use"`);
    } else if (loader.test.global || loader.test.sticky) {
      problems.push(`Loader test ${loader.test} must not use the g or y flag`);
    }
  }
  for (const [name, options] of Object.entries(config.rules ?? {})) {
    if (options !== false && (typeof options !== "object" || options === null)) {
      problems.push(`Options for rule "${name}" must be an object, a list or false`);
      continue;
    }
    for (const entry of options === false ? [] : [options].flat()) {
      const severity = (entry as { severity?: unknown })?.severity;
      if (severity !== undefined && !["info", "warn", "error"].includes(severity as string)) {
        problems.push(`Rule "${name}": severity must be "info", "warn" or "error"`);
      }
    }
  }
  for (const key of ["plugins", "reporters"] as const) {
    const list = config[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || !list.every((e) => typeof e === "string" || (Array.isArray(e) && typeof e[0] === "string"))) {
      problems.push(`"${key}" entries must be a name or [name, options]`);
    }
  }
  const onlyKeys = (label: string, value: object | undefined, allowed: string[]) => {
    for (const key of Object.keys(value ?? {})) {
      if (!allowed.includes(key)) problems.push(`Unknown setting "${label}.${key}"`);
    }
  };
  const scores = ["adoption", "tokens", "compliance"];
  onlyKeys("designSystem", config.designSystem, ["packages", "ignore"]);
  onlyKeys("scoring", config.scoring, ["weights", "penalties", "formulas", "custom"]);
  for (const [name, score] of Object.entries(config.scoring?.custom ?? {})) {
    if (!SCORE_NAME.test(name) || [...scores, "overall"].includes(name)) {
      problems.push(`scoring.custom.${name}: use a name of letters, digits, "-" or "_" that is not a built-in score`);
    }
    if (!isStringList(score?.rules) || !score.rules.length) {
      problems.push(`scoring.custom.${name}.rules must list rule names`);
    }
    if (score?.weight !== undefined && !(typeof score.weight === "number" && score.weight >= 0)) {
      problems.push(`scoring.custom.${name}.weight must be 0 or more`);
    }
    if (score?.formula !== undefined && typeof score.formula !== "function") {
      problems.push(`scoring.custom.${name}.formula must be a function`);
    }
    if (score?.checks !== undefined && typeof score.checks !== "boolean") {
      problems.push(`scoring.custom.${name}.checks must be true or false`);
    }
    if (score?.checks && score.formula !== undefined) {
      problems.push(`scoring.custom.${name}: use "checks" or "formula", not both`);
    }
    onlyKeys(`scoring.custom.${name}`, score, ["rules", "weight", "formula", "checks"]);
  }
  onlyKeys("scoring.weights", config.scoring?.weights, scores);
  onlyKeys("scoring.penalties", config.scoring?.penalties, ["error", "warn"]);
  onlyKeys("scoring.formulas", config.scoring?.formulas, scores);
  for (const key of ["weights", "penalties"] as const) {
    for (const [name, value] of Object.entries(config.scoring?.[key] ?? {})) {
      if (!(typeof value === "number" && value >= 0)) problems.push(`scoring.${key}.${name} must be 0 or more`);
    }
  }
  return problems;
}

const toPairs = (list: Array<string | [string, any]>): Array<[string, any]> =>
  list.map((entry) => (typeof entry === "string" ? [entry, {}] : [entry[0], entry[1] ?? {}]));

/** Entries that are paths name a design system inside the repository; the rest are import sources */
function splitDesignSystem(entries: string[], root: string): { packages: string[]; paths: string[] } {
  const packages: string[] = [];
  const paths: string[] = [];
  const missing: string[] = [];
  for (const entry of entries) {
    const explicit = path.isAbsolute(entry) || /^\.\.?(\/|$)/.test(entry);
    const target = path.resolve(root, entry);
    if (fs.existsSync(target)) paths.push(target);
    else if (explicit) missing.push(entry);
    else packages.push(entry);
  }
  if (missing.length) {
    throw new Error(`Invalid configuration:\n  - "designSystem.packages" path not found: ${missing.join(", ")}`);
  }
  return { packages, paths };
}

/** The root and the folders down to each include glob and design system path, where tsconfig files sit */
function projectFolders(root: string, include: string[], paths: string[]): string[] {
  const folders = new Set([root]);
  const starts = include.map((glob) => {
    const parts = glob.replace(/^\.\//, "").split("/").slice(0, -1);
    const end = parts.findIndex((part) => /[*?{[]/.test(part));
    return path.resolve(root, ...parts.slice(0, end === -1 ? parts.length : end));
  });
  for (let folder of [...starts, ...paths]) {
    while (folder.startsWith(root + path.sep)) {
      folders.add(folder);
      folder = path.dirname(folder);
    }
  }
  return [...folders];
}

/** Only the "scoring" setting, for reading stored scans without scanning */
export function loadScoring(configPath: string, builtins: Builtins): ScoringConfig {
  const file = path.resolve(configPath);
  const root = path.dirname(file);
  try {
    return expand(loadModule(file, root), builtins, root).scoring ?? {};
  } catch (error) {
    throw new Error(`Failed to load scoring from ${file}: ${(error as Error).message}`);
  }
}

export function loadConfig(configPath: string, builtins: Builtins, defaults: Partial<StileConfig> = {}): ResolvedConfig {
  const file = path.resolve(configPath);
  if (!fs.existsSync(file)) throw new Error(`Configuration file not found: ${file}`);
  const root = path.dirname(file);

  let raw: Partial<StileConfig>;
  try {
    raw = loadModule(file, root);
  } catch (error) {
    throw new Error(`Failed to load configuration: ${(error as Error).message}`);
  }

  // Defaults apply underneath presets and the user's own settings
  const config = merge(defaults, expand(raw, builtins, root));
  const problems = validate(config);
  if (problems.length) throw new Error(`Invalid configuration:\n  - ${problems.join("\n  - ")}`);

  const rules: ResolvedConfig["rules"] = {};
  for (const [name, options] of Object.entries(config.rules ?? {})) {
    if (options !== false) rules[name] = options;
  }

  const reporters = toPairs(raw.reporters ?? config.reporters ?? []);
  const preset = expand({ extends: raw.extends }, builtins, root);
  const presetReporters = toPairs(preset.reporters ?? []);

  const include = config.include ?? ["src/**/*"];
  const { packages, paths } = splitDesignSystem(config.designSystem?.packages ?? [], root);
  const folders = projectFolders(root, include, paths);

  return {
    project: config.project as string,
    root,
    include,
    // A folder named on its own excludes everything inside it
    exclude: [
      ...DEFAULT_EXCLUDES,
      ...(config.exclude ?? []).flatMap((pattern) => {
        const clean = pattern.replace(/^\.\//, "").replace(/\/+$/, "");
        return [clean, `${clean}/**`];
      }),
    ],
    designSystem: {
      packages,
      paths,
      root,
      aliases: [...readAliases(folders), ...readPackageAliases(root, folders)],
      ignore: config.designSystem?.ignore ?? [],
      tokens: config.tokens ? readTokens(path.resolve(root, config.tokens)) : [],
    },
    loaders: config.loaders ?? [],
    rules,
    plugins: toPairs(config.plugins ?? []),
    reporters,
    replacedReporters: presetReporters.map(([name]) => name).filter((name) => !reporters.some(([own]) => own === name)),
    turnedOffRules: Object.entries(preset.rules ?? {})
      .filter(([name, options]) => options !== false && raw.rules?.[name] === false)
      .map(([name]) => name),
    scoring: config.scoring ?? {},
  };
}
