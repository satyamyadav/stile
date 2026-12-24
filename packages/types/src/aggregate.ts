/** Query semantics shared by all stores (TRD section 8). */
import { FactTotal, ProjectSummary, Query, QueryResult, Report, ScoringConfig } from "./contracts";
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

const summary = ({ scan, counts, scores }: Report): ProjectSummary => ({ scan, counts, scores });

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
      const counts = projects.reduce((sum, p) => addCounts(sum, p.counts), emptyCounts());
      return { type: "latest", projects, total: { counts, scores: computeScores(counts, options.scoring) } };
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
      return { type: "facts", facts: facts.slice(0, query.limit ?? 100) };
    }
  }
}
