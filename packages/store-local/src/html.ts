/** Static HTML report over a Store (TRD section 10). No scripts and no external requests. */
import { builtOnSystem, FactTotal, Query, QueryResult, Scores, Store, systemShares } from "@stile/types";

type Result<T extends Query["type"]> = Extract<QueryResult, { type: T }>;
type TrendPoint = Result<"trend">["points"][number];

const MAX_FINDINGS = 50;
const MAX_COMPONENTS = 100;
const SEVERITY_ORDER: Record<string, number> = { error: 0, warn: 1, info: 2 };
interface Series {
  label: string;
  of(scores: Scores): number | null;
}

const BUILT_IN: Series[] = [
  { label: "Overall", of: (s) => s.overall },
  { label: "Adoption", of: (s) => s.adoption },
  { label: "Token coverage", of: (s) => s.tokens },
  { label: "Compliance", of: (s) => s.compliance },
];

/** The built-in scores, then any the scanned projects define */
function seriesOf(points: Array<{ scores: Scores }>): Series[] {
  const names = [...new Set(points.flatMap((p) => Object.keys(p.scores.custom ?? {})))].sort();
  return [...BUILT_IN, ...names.map((name) => ({ label: name, of: (s: Scores) => s.custom?.[name] ?? null }))];
}

/** Line colours repeat after the last one */
const color = (series: number) => `s${(series % 8) + 1}`;

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const esc = (value: unknown): string => String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

const hasScore = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const percent = (value: number | null): string => (hasScore(value) ? `${(value * 100).toFixed(1)}%` : "n/a");

function table(headers: string[], rows: unknown[][], empty: string): string {
  if (rows.length === 0) return `<p class="muted">${esc(empty)}</p>`;
  const head = headers.map((h) => `<th>${esc(h)}</th>`).join("");
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("");
  return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const WIDTH = 720;
const HEIGHT = 240;
const PLOT = { left: 44, right: 12, top: 10, bottom: 26 };

/** One line per score; a day without data breaks the line */
function chart(project: string, points: TrendPoint[], all: Series[]): string {
  const times = points.map((p) => Date.parse(p.day));
  const first = Math.min(...times);
  const span = Math.max(...times) - first;
  const width = WIDTH - PLOT.left - PLOT.right;
  const x = (i: number) => (PLOT.left + (span > 0 ? (times[i] - first) / span : 0.5) * width).toFixed(1);
  const y = (score: number) =>
    (PLOT.top + (1 - Math.min(1, Math.max(0, score))) * (HEIGHT - PLOT.top - PLOT.bottom)).toFixed(1);

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map(
      (tick) =>
        `<line class="grid" x1="${PLOT.left}" x2="${WIDTH - PLOT.right}" y1="${y(tick)}" y2="${y(tick)}"/>` +
        `<text x="${PLOT.left - 6}" y="${y(tick)}" text-anchor="end" dominant-baseline="middle">${tick * 100}%</text>`
    )
    .join("");

  const lines = all.map(({ of, label }, series) => {
    let path = "";
    let pen = "M";
    let dots = "";
    points.forEach((point, i) => {
      const score = of(point.scores);
      if (!hasScore(score)) {
        pen = "M";
        return;
      }
      path += `${pen}${x(i)} ${y(score)} `;
      pen = "L";
      dots +=
        `<circle class="dot ${color(series)}" cx="${x(i)}" cy="${y(score)}" r="4">` +
        `<title>${esc(`${label}, ${point.day}: ${percent(score)}`)}</title></circle>`;
    });
    return (path ? `<path class="line ${color(series)}" d="${path.trim()}"/>` : "") + dots;
  }).join("");

  const day = (i: number, position: number, anchor: string) =>
    `<text x="${position}" y="${HEIGHT - 6}" text-anchor="${anchor}">${esc(points[i].day)}</text>`;
  const axis =
    span > 0
      ? day(0, PLOT.left, "start") + day(points.length - 1, WIDTH - PLOT.right, "end")
      : day(0, PLOT.left + width / 2, "middle");

  return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${esc(`Score trend for ${project}`)}">${grid}${axis}${lines}</svg>`;
}

function trendSection(points: TrendPoint[]): string {
  if (points.length === 0) return `<p class="muted">No scans in this period.</p>`;
  const projects = new Map<string, TrendPoint[]>();
  for (const point of points) {
    const list = projects.get(point.scan.project);
    if (list) list.push(point);
    else projects.set(point.scan.project, [point]);
  }
  const series = seriesOf(points);
  const legend = series.map((s, i) => `<span><i class="key ${color(i)}"></i>${esc(s.label)}</span>`).join("");
  const charts = [...projects]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([project, list]) => {
      const rows = list.map((p) => [p.day, ...series.map((s) => percent(s.of(p.scores)))]);
      return (
        `<h3>${esc(project)}</h3>${chart(project, list, series)}` +
        `<details><summary>Data table</summary>${table(["Day", ...series.map((s) => s.label)], rows, "")}</details>`
      );
    });
  return `<p class="legend">${legend}</p>${charts.join("")}`;
}

const details = (data: FactTotal["data"]): string =>
  Object.entries(data ?? {})
    .filter(([key]) => key !== "category" && key !== "systems")
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");

function byProject(facts: FactTotal[]): Array<[string, FactTotal[]]> {
  const projects = new Map<string, FactTotal[]>();
  for (const fact of facts) {
    const list = projects.get(fact.project);
    if (list) list.push(fact);
    else projects.set(fact.project, [fact]);
  }
  return [...projects].sort(([a], [b]) => a.localeCompare(b));
}

/** Local components that are built on the design system, and their part of all component uses */
function builtSection(facts: FactTotal[]): string {
  const projects = byProject(facts)
    .map(([project, list]) => ({ project, ...builtOnSystem(list) }))
    .filter(({ components }) => components.length);
  if (projects.length === 0) return "";
  const rows = projects
    .flatMap(({ project, components }) => components.map(({ name, uses }) => ({ project, name, uses })))
    .sort((a, b) => b.uses - a.uses);
  return `<h2>Built on the design system</h2>
<p class="muted">Local components that use the design system and are at most 30% custom inside. Not part of any score.</p>
${table(["Project", "Share of component uses", "Components"], projects.map((p) => [p.project, percent(p.share), p.components.length]), "")}
<details><summary>Components</summary>${table(
    ["Project", "Component", "Uses"], rows.slice(0, MAX_COMPONENTS).map((r) => [r.project, r.name, r.uses]), ""
  )}${rows.length > MAX_COMPONENTS ? `<p class="muted">Showing ${MAX_COMPONENTS} of ${rows.length}.</p>` : ""}</details>
`;
}

/** Each design system's part of a project's component uses, for projects with several */
function designSystemSection(facts: FactTotal[]): string {
  const rows = byProject(facts)
    .flatMap(([project, list]) => {
      const { systems, several } = systemShares(list);
      return several ? systems.map(({ system, share, uses }) => [project, system, percent(share), uses]) : [];
    });
  if (rows.length === 0) return "";
  return `<h2>Design systems</h2>
<p class="muted">Share of all component uses; the shares add up to adoption.</p>
${table(["Project", "Design system", "Share", "Uses"], rows, "")}
`;
}

export async function renderHtmlReport(
  store: Store,
  options: { project?: string; days?: number } = {}
): Promise<string> {
  const { project, days } = options;
  const all = Number.MAX_SAFE_INTEGER;
  const latest = (await store.query({ type: "latest", project })) as Result<"latest">;
  const trend = (await store.query({ type: "trend", project, days })) as Result<"trend">;
  const findings = (await store.query({ type: "findings", project, limit: all })) as Result<"findings">;
  const components = (await store.query({ type: "facts", kind: "component", project, limit: all })) as Result<"facts">;
  const dependencies = (await store.query({ type: "facts", kind: "dependency", project, limit: all })) as Result<"facts">;

  const series = seriesOf(latest.projects);
  const scoreCells = (scores: Scores) => series.map((s) => percent(s.of(scores)));
  const scoreRows = latest.projects.map((p) => [p.scan.project, ...scoreCells(p.scores), `${p.scan.timestamp.slice(0, 16).replace("T", " ")} UTC`]);
  if (latest.projects.length > 0) scoreRows.push(["Total", ...scoreCells(latest.total.scores), ""]);

  const topFindings = [...findings.findings]
    .sort(
      (a, b) =>
        (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) ||
        a.project.localeCompare(b.project) ||
        a.file.localeCompare(b.file)
    )
    .slice(0, MAX_FINDINGS);

  const shown = (count: number, total: number) =>
    total > count ? `<p class="muted">Showing ${count} of ${total}.</p>` : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Stile report</title>
<style>
:root { color-scheme: light dark; --surface: #ffffff; --text: #191919; --muted: #666666; --grid: #e5e5e5;
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --s4: #f2a600;
  --s5: #9b5de5; --s6: #e5484d; --s7: #6b8e23; --s8: #d6409f; }
@media (prefers-color-scheme: dark) {
  :root { --surface: #191919; --text: #efefef; --muted: #9c9c9c; --grid: #333333;
    --s1: #338ced; --s2: #e76624; --s3: #00a888; --s4: #d28e05; }
}
body { margin: 0 auto; max-width: 60rem; padding: 1.5rem; background: var(--surface); color: var(--text);
  font: 14px/1.5 system-ui, sans-serif; }
.muted { color: var(--muted); }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: 0.3rem 0.6rem; border-bottom: 1px solid var(--grid); }
svg { width: 100%; height: auto; }
svg text { fill: var(--muted); font-size: 11px; }
.grid { stroke: var(--grid); }
.line { fill: none; stroke-width: 2; }
.dot { stroke: var(--surface); stroke-width: 2; }
.legend span { margin-right: 1rem; }
.key { display: inline-block; width: 0.75rem; height: 0.75rem; margin-right: 0.35rem; }
.line.s1 { stroke: var(--s1); } .dot.s1, .key.s1 { fill: var(--s1); background: var(--s1); }
.line.s2 { stroke: var(--s2); } .dot.s2, .key.s2 { fill: var(--s2); background: var(--s2); }
.line.s3 { stroke: var(--s3); } .dot.s3, .key.s3 { fill: var(--s3); background: var(--s3); }
.line.s4 { stroke: var(--s4); } .dot.s4, .key.s4 { fill: var(--s4); background: var(--s4); }
.line.s5 { stroke: var(--s5); } .dot.s5, .key.s5 { fill: var(--s5); background: var(--s5); }
.line.s6 { stroke: var(--s6); } .dot.s6, .key.s6 { fill: var(--s6); background: var(--s6); }
.line.s7 { stroke: var(--s7); } .dot.s7, .key.s7 { fill: var(--s7); background: var(--s7); }
.line.s8 { stroke: var(--s8); } .dot.s8, .key.s8 { fill: var(--s8); background: var(--s8); }
</style>
</head>
<body>
<h1>Stile report</h1>
<h2>Latest scores</h2>
${table(["Project", ...series.map((s) => s.label), "Scanned"], scoreRows, "No scans yet.")}
<h2>Trend</h2>
${trendSection(trend.points)}
<h2>Top findings</h2>
${table(
  ["Severity", "Project", "Rule", "Location", "Message"],
  topFindings.map((f) => [f.severity, f.project, f.rule, f.line ? `${f.file}:${f.line}` : f.file, f.message]),
  "No findings."
)}
${shown(topFindings.length, findings.total)}
${designSystemSection(components.facts)}${builtSection(components.facts)}<h2>Component usage</h2>
${table(
  ["Project", "Component", "Category", "Details", "Uses"],
  components.facts
    .slice(0, MAX_COMPONENTS)
    .map((f) => [f.project, f.name, f.data?.["category"], details(f.data), f.count]),
  "No component usage recorded."
)}
${shown(Math.min(components.facts.length, MAX_COMPONENTS), components.facts.length)}
<h2>Dependency versions</h2>
${table(
  ["Project", "Package", "Version"],
  [...dependencies.facts]
    .sort((a, b) => a.name.localeCompare(b.name) || a.project.localeCompare(b.project))
    .map((f) => [f.project, f.name, f.value]),
  "No dependencies tracked."
)}
</body>
</html>
`;
}
