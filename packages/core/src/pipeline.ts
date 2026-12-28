/** Sets up the extensions named in the config and runs a scan. */
import { createHash, randomUUID } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { glob } from "glob";
import {
  computeScores,
  customScores, countReport, DEFAULT_PENALTIES, DEFAULT_WEIGHTS, emptyCounts,
  Fact, Finding, Loader, LoadResult, Plugin, Report, Reporter, Rule, RunContext, RunError,
  ScoringConfig, SourceFile,
} from "@stile/types";
import { ResolvedConfig } from "./config";
import { assertContract, Builtins, resolveExtension } from "./extensions";
import { repositoryInfo } from "./git";

export const TOOL_VERSION = "0.5.0";

const SEVERITIES = ["info", "warn", "error"];

interface ActiveRule {
  key: string;
  rule: Rule;
  options: any;
}

export interface Pipeline {
  config: ResolvedConfig;
  run: RunContext;
  loaders: Array<{ test: RegExp; loader: Loader }>;
  rules: ActiveRule[];
  plugins: Plugin[];
  /** "branches" limits a reporter to scans of those git branches */
  reporters: Array<{ reporter: Reporter; optional: boolean; branches?: string[] }>;
}

/** Orders rules so that each runs after the rules it names */
function orderRules(rules: ActiveRule[]): ActiveRule[] {
  const byName = new Map(rules.map((r) => [r.rule.name, r]));
  const done = new Set<ActiveRule>();
  const active = new Set<ActiveRule>();
  const ordered: ActiveRule[] = [];
  const visit = (entry: ActiveRule) => {
    if (done.has(entry)) return;
    if (active.has(entry)) throw new Error(`Rules depend on each other in a circle at "${entry.key}"`);
    active.add(entry);
    for (const name of entry.rule.after ?? []) {
      const dependency = byName.get(name);
      if (dependency) visit(dependency);
    }
    active.delete(entry);
    done.add(entry);
    ordered.push(entry);
  };
  rules.forEach(visit);
  return ordered;
}

/** Loads and checks every extension, so problems surface before scanning */
export function createPipeline(config: ResolvedConfig, builtins: Builtins): Pipeline {
  const { root, project } = config;
  const run: RunContext = { project, root };

  const loaders = config.loaders.map(({ test, use }) => {
    const loader = resolveExtension("loader", use, builtins.loaders, root);
    assertContract("loader", use, loader, "load");
    return { test, loader };
  });

  const rules = Object.entries(config.rules).map(([key, options]) => {
    const rule = resolveExtension("rule", key, builtins.rules, root);
    assertContract("rule", key, rule, "run");
    const problems = rule.validate?.(options) ?? [];
    if (problems.length) throw new Error(`Invalid options for rule "${key}":\n  - ${problems.join("\n  - ")}`);
    return { key, rule, options };
  });
  if (!rules.length) throw new Error("No rules are enabled");

  const plugins = config.plugins.map(([name, options]) => {
    const factory = resolveExtension("plugin", name, builtins.plugins, root);
    if (typeof factory !== "function") throw new Error(`plugin "${name}" must export a function`);
    const plugin = factory(options, run);
    if (!plugin || plugin.apiVersion !== 1) throw new Error(`plugin "${name}" has an unsupported apiVersion`);
    return plugin;
  });

  // A misspelled rule would otherwise score a perfect 100%
  const active = new Set(rules.map(({ rule }) => rule.name));
  for (const [name, score] of Object.entries(config.scoring.custom ?? {})) {
    const unknown = score.rules.filter((rule) => !active.has(rule));
    if (unknown.length) {
      throw new Error(`scoring.custom.${name} names ${unknown.join(", ")}, which is not an enabled rule`);
    }
  }

  const reporters = config.reporters.map(([name, options]) => {
    const factory = resolveExtension("reporter", name, builtins.reporters, root);
    if (typeof factory !== "function") throw new Error(`reporter "${name}" must export a function`);
    const reporter = factory(options, run);
    assertContract("reporter", name, reporter, "send");
    const branches: unknown = options?.branches;
    if (branches !== undefined && !(Array.isArray(branches) && branches.every((b) => typeof b === "string"))) {
      throw new Error(`reporter "${name}": "branches" must be a list of branch names`);
    }
    return { reporter, optional: options?.optional === true, branches: branches as string[] | undefined };
  });

  return { config, run, loaders, rules: orderRules(rules), plugins, reporters };
}

function toPosix(file: string): string {
  return file.split(path.sep).join("/");
}

async function findFiles(patterns: string[], config: ResolvedConfig): Promise<string[]> {
  if (!patterns.length) return [];
  const negated = patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1));
  const files = await glob(patterns.filter((p) => !p.startsWith("!")), {
    cwd: config.root,
    ignore: [...config.exclude, ...negated],
    nodir: true,
  });
  return files.map(toPosix).sort();
}

async function extension<T>(label: string, work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if ((error as Error).name === "ParseError") throw error;
    throw new Error(`${label} failed: ${(error as Error).message}`);
  }
}

function scoringVersion(config: ResolvedConfig): string {
  const { weights, penalties, formulas, custom } = config.scoring;
  const definition = JSON.stringify({
    // Raise when the built-in score definitions change
    revision: 2,
    weights: { ...DEFAULT_WEIGHTS, ...weights },
    penalties: { ...DEFAULT_PENALTIES, ...penalties },
    formulas: Object.entries(formulas ?? {}).map(([name, fn]) => [name, String(fn)]).sort(),
    // Left out when unused, so that existing versions do not change
    ...(custom && { custom: Object.entries(custom).map(([name, s]) => [name, s.rules, s.weight ?? 0, String(s.formula), ...(s.checks ? ["checks"] : [])]).sort() }),
  });
  return createHash("sha256").update(definition).digest("hex").slice(0, 12);
}

/** Adoption needs a design system and token coverage needs tokens; without them they are n/a */
function applicableScoring(config: ResolvedConfig): ScoringConfig {
  const missing = () => null;
  return {
    ...config.scoring,
    formulas: {
      ...(!config.designSystem.packages.length && !config.designSystem.paths?.length && { adoption: missing }),
      ...(!config.designSystem.tokens.length && { tokens: missing }),
      ...config.scoring.formulas,
    },
  };
}

export interface ScanOptions {
  /** Scan only these of the matched files, as paths relative to the root */
  only?: string[];
}

export async function scan(pipeline: Pipeline, now = new Date(), options: ScanOptions = {}): Promise<Report> {
  const { config, run } = pipeline;
  const findings: Finding[] = [];
  const facts: Fact[] = [];
  const errors: RunError[] = [];
  const base = { files: 0, checkedFiles: 0 };

  for (const plugin of pipeline.plugins) {
    await extension(`Plugin "${plugin.name}"`, () => plugin.beforeScan?.(run));
  }

  const included = await findFiles(config.include, config);
  // Each rule's extra files are matched separately, so they reach only that rule
  const extraByRule = new Map<ActiveRule, Set<string>>();
  for (const active of pipeline.rules) {
    const { files = [] } = active.rule;
    const patterns = typeof files === "function" ? files(config.root) : files;
    extraByRule.set(active, new Set(await findFiles(patterns, config)));
  }
  const extra = [...extraByRule.values()].flatMap((files) => [...files]);
  let matched = 0;
  const only = options.only && new Set(options.only);

  for (const relative of new Set([...included, ...extra])) {
    if (only && !only.has(relative)) continue;
    const isIncluded = included.includes(relative);
    const entry = pipeline.loaders.find((l) => l.test.test(relative));
    if (!entry) continue;

    const file: SourceFile = { path: relative, absolutePath: path.join(config.root, relative), content: "" };
    let input: LoadResult;
    try {
      file.content = fs.readFileSync(file.absolutePath, "utf-8");
      input = await extension(`Loader "${entry.loader.name}" on ${relative}`, () => entry.loader.load(file));
    } catch (error) {
      const unreadable = (error as NodeJS.ErrnoException).code !== undefined;
      if (!unreadable && (error as Error).name !== "ParseError") throw error;
      errors.push({ file: relative, source: entry.loader.name, message: (error as Error).message });
      continue;
    }

    if (isIncluded) matched++;
    base.files++;
    let checked = false;
    const shared = new Map<string, unknown>();

    for (const active of pipeline.rules) {
      const { key, rule, options } = active;
      if (!rule.accepts.includes(input.kind)) continue;
      if (!isIncluded && !extraByRule.get(active)?.has(relative)) continue;
      checked = checked || rule.checks !== false;
      const configured = Array.isArray(options) ? undefined : options.severity;

      await extension(`Rule "${key}" on ${relative}`, () =>
        rule.run(
          {
            file,
            input,
            designSystem: config.designSystem,
            report: (finding) => {
              const at = finding.line !== undefined && input.sourceMap
                ? input.sourceMap.originalPosition({ line: finding.line, column: finding.column ?? 1 })
                : {};
              // What a rule could not read stays info, whatever severity the rule is set to
              const unclear = finding.data?.["unclear"] === true;
              const severity = unclear ? "info" : configured ?? finding.severity ?? "warn";
              if (!SEVERITIES.includes(severity)) throw new Error(`unknown severity "${severity}"`);
              findings.push({ ...finding, ...at, severity, rule: rule.name, file: relative });
            },
            fact: (fact) => {
              const at = fact.line !== undefined && input.sourceMap
                ? { line: input.sourceMap.originalPosition({ line: fact.line, column: 1 }).line }
                : {};
              facts.push({ ...fact, ...at, count: fact.count ?? 1, rule: rule.name, file: relative });
            },
            share: (name, value) => void shared.set(name, value),
            use: <T>(name: string) => shared.get(name) as T | undefined,
          },
          options
        )
      );
    }
    if (checked) base.checkedFiles++;
  }

  if (!only && !matched && !errors.length) {
    throw new Error(`No files matched ${config.include.join(", ")} under ${config.root}`);
  }

  const counts = { ...emptyCounts(), ...countReport(base, findings, facts, config.scoring) };
  const report: Report = {
    schemaVersion: 1,
    scan: {
      scanId: randomUUID(),
      project: config.project,
      ...repositoryInfo(config.root),
      timestamp: now.toISOString(),
      toolVersion: TOOL_VERSION,
      scoringVersion: scoringVersion(config),
    },
    findings,
    facts,
    counts,
    scores: computeScores(counts, applicableScoring(config), customScores(base, findings, config.scoring, facts)),
    errors,
  };

  for (const plugin of pipeline.plugins) {
    await extension(`Plugin "${plugin.name}"`, () => plugin.afterScan?.(run, report));
  }
  return report;
}

export interface Delivery {
  reporter: string;
  optional: boolean;
  message: string;
  /** Left out on purpose, not a failure */
  skipped?: boolean;
}

/** Sends to local reporters first. One failure doesn't stop the others. */
export async function deliver(pipeline: Pipeline, report: Report): Promise<Delivery[]> {
  const ordered = [...pipeline.reporters].sort((a, b) => Number(!!a.reporter.remote) - Number(!!b.reporter.remote));
  const failures: Delivery[] = [];
  for (const { reporter, optional, branches } of ordered) {
    const { branch } = report.scan;
    if (branches && !(branch !== undefined && branches.includes(branch))) {
      const message = `branch ${branch ?? "unknown"} is not one of ${branches.join(", ")}`;
      failures.push({ reporter: reporter.name, optional, message, skipped: true });
      continue;
    }
    try {
      await reporter.send(report);
    } catch (error) {
      // Message only: error objects can carry headers and request bodies
      failures.push({ reporter: reporter.name, optional, message: (error as Error).message });
    }
  }
  return failures;
}
