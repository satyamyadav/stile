/** Query semantics shared by all stores (TRD section 8). */
import { Fact, FactTotal, ProjectSummary, Query, QueryResult, Report, ScoringConfig, SystemShare } from "./contracts";
import { addCounts, computeScores, emptyCounts } from "./scoring";

const DAY_MS = 24 * 60 * 60 * 1000;

function newestFirst(a: Report, b: Report): number {
  return b.scan.timestamp.localeCompare(a.scan.timestamp);
}

function latestBy(reports: Report[], key: (report: Report) => string): Report[] {
  const seen = new Map<string, Report>();
  for (const report of [...reports].sort(newestFirst)) {
    if (!seen.has(key(report))) seen.set(key(report), report);
  }
  return [...seen.values()];
}

const SCORES = ["adoption", "tokens", "compliance"] as const;

/** A report cut down to what a trend point is made of, so that a year of them fits in memory */
export function trendReport(report: Report): Report {
  const kept = new Map<string, Fact>();
  for (const fact of report.facts) {
    const dependency = fact.kind === "dependency";
    if (fact.kind !== "component" && !dependency) continue;
    const key = JSON.stringify([fact.kind, dependency && [fact.name, fact.value], fact.data]);
    const total = kept.get(key);
    if (total) total.count += fact.count;
    else kept.set(key, { ...fact });
  }
  return { ...report, findings: [], facts: [...kept.values()], errors: [] };
}

/** Each total score counts only the projects that have that score */
function totals(projects: ProjectSummary[], scoring: ScoringConfig = {}) {
  const sum = (list: ProjectSummary[]) => list.reduce((all, p) => addCounts(all, p.counts), emptyCounts());
  const formulas: ScoringConfig["formulas"] = {};
  for (const key of SCORES) {
    const value = computeScores(sum(projects.filter((p) => p.scores[key] !== null)), scoring)[key];
    formulas[key] = () => value;
  }
  const counts = sum(projects);
  // A custom score's total weighs each project by the files it checked
  const names = [...new Set(projects.flatMap((p) => Object.keys(p.scores.custom ?? {})))];
  const custom = Object.fromEntries(
    names.map((name) => {
      let value = 0;
      let files = 0;
      for (const { scores, counts } of projects) {
        const score = scores.custom?.[name];
        if (typeof score !== "number") continue;
        value += score * counts.checkedFiles;
        files += counts.checkedFiles;
      }
      return [name, files ? value / files : null];
    })
  );
  return { counts, scores: computeScores(counts, { ...scoring, formulas }, custom) };
}

/**
 * Each design system's part of all component uses, largest first. "several" says
 * whether there is more than one to tell apart. Takes component facts only.
 */
export function systemShares(facts: Array<Pick<Fact, "data" | "count">>): { systems: SystemShare[]; several: boolean } {
  const uses = new Map<string, number>();
  let total = 0;
  let several = false;
  for (const { data, count } of facts) {
    if (data?.["category"] === "ignored") continue;
    total += count;
    const system = data?.["category"] === "ds" ? data["system"] : undefined;
    if (system === undefined) continue;
    uses.set(system, (uses.get(system) ?? 0) + count);
    several ||= data?.["systems"] !== undefined;
  }
  const systems = [...uses]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([system, count]) => ({ system, uses: count, share: count / total }));
  return { systems, several: several || systems.length > 1 };
}

/** The value of a "component" fact for a local component that is built on the design system */
export const BUILT_ON_SYSTEM = "built-on-system";

/** The part of all component uses that is of local components built on the design system. Takes component facts only. */
export function builtOnSystem(
  facts: Array<Pick<Fact, "name" | "value" | "data" | "count">>
): { share: number; components: Array<{ name: string; uses: number }> } {
  const uses = new Map<string, number>();
  let total = 0;
  let built = 0;
  for (const { name, value, data, count } of facts) {
    if (data?.["category"] === "ignored") continue;
    total += count;
    if (value !== BUILT_ON_SYSTEM) continue;
    built += count;
    uses.set(name, (uses.get(name) ?? 0) + count);
  }
  const components = [...uses]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, uses: count }));
  return { share: total ? built / total : 0, components };
}

function summary({ scan, counts, scores, facts }: Report): ProjectSummary {
  const { systems } = systemShares(facts.filter((f) => f.kind === "component"));
  const versions = new Map<string, { name: string; version: string }>();
  for (const { kind, name, value } of facts) {
    if (kind === "dependency") versions.set(`${name}\n${value}`, { name, version: String(value) });
  }
  const dependencies = [...versions.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return { scan, counts, scores, ...(systems.length && { systems }), ...(dependencies.length && { dependencies }) };
}

export function runQuery(
  reports: Report[],
  query: Query,
  options: { scoring?: ScoringConfig; now?: Date } = {}
): QueryResult {
  const scoped = query.project ? reports.filter((r) => r.scan.project === query.project) : reports;
  const latest = () =>
    latestBy(scoped, (r) => r.scan.project).sort((a, b) => a.scan.project.localeCompare(b.scan.project));

  switch (query.type) {
    case "latest": {
      const projects = latest().map(summary);
      return { type: "latest", projects, total: totals(projects, options.scoring) };
    }
    case "trend": {
      const since = query.days
        ? new Date((options.now ?? new Date()).getTime() - query.days * DAY_MS).toISOString()
        : "";
      const points = latestBy(
        scoped.filter((r) => r.scan.timestamp >= since),
        (r) => `${r.scan.project}\n${r.scan.timestamp.slice(0, 10)}`
      )
        .sort((a, b) => a.scan.timestamp.localeCompare(b.scan.timestamp))
        .map((r) => ({ ...summary(r), day: r.scan.timestamp.slice(0, 10) }));
      return { type: "trend", points };
    }
    case "findings": {
      const all = latest().flatMap((r) =>
        r.findings
          .filter((f) => !query.rule || f.rule === query.rule)
          .map((f) => ({ ...f, project: r.scan.project }))
      );
      return { type: "findings", findings: all.slice(0, query.limit ?? 100), total: all.length };
    }
    case "facts": {
      const totals = new Map<string, FactTotal>();
      for (const report of latest()) {
        for (const fact of report.facts) {
          if (fact.kind !== query.kind) continue;
          const key = JSON.stringify([report.scan.project, fact.name, fact.value, fact.data]);
          const total = totals.get(key);
          if (total) total.count += fact.count;
          else {
            totals.set(key, {
              project: report.scan.project,
              name: fact.name,
              value: fact.value,
              data: fact.data,
              count: fact.count,
            });
          }
        }
      }
      const facts = [...totals.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      return { type: "facts", facts: facts.slice(0, query.limit ?? 100), total: facts.length };
    }
  }
}
