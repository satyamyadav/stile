import { existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { computeScores, emptyCounts, Report, Store } from "@stile/types";
import { createLocalStore, localReporter, renderHtmlReport, summarize } from "./index";

function report(scanId: string, timestamp: string, dsUses: number, project = "web"): Report {
  const counts = { ...emptyCounts(), dsUses, customUses: 10 - dsUses };
  return {
    schemaVersion: 1,
    scan: { scanId, project, timestamp, toolVersion: "1", scoringVersion: "a" },
    findings: [],
    facts: [],
    counts,
    scores: computeScores(counts),
    errors: [],
  };
}

describe("store-local", () => {
  let dir: string;
  let file: string;
  let store: Store;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "stile-store-"));
    file = join(dir, "nested", "stile.db");
    store = createLocalStore(file);
  });
  afterEach(async () => {
    await store.close?.();
    rmSync(dir, { recursive: true, force: true });
  });

  it("creates the parent directory", () => {
    expect(existsSync(file)).toBe(true);
  });

  it("uses the given formulas for totals", async () => {
    const custom = createLocalStore(file, { scoring: { formulas: { adoption: () => 0.25 } } });
    await custom.save(report("1", "2026-12-01T10:00:00.000Z", 6));
    const result = await custom.query({ type: "latest" });
    expect(result.type === "latest" && result.total.scores.adoption).toBe(0.25);
    await custom.close?.();
  });

  it("leaves totals unchanged when a scan is saved twice", async () => {
    await store.save(report("1", "2026-12-01T10:00:00.000Z", 6));
    const before = await store.query({ type: "latest" });
    await store.save(report("1", "2026-12-01T10:00:00.000Z", 6));
    expect(await store.query({ type: "latest" })).toEqual(before);
    expect(before).toMatchObject({ total: { counts: { dsUses: 6, customUses: 4 } } });
  });

  it("uses the latest scan per project per day in the trend", async () => {
    await store.save(report("2", "2026-12-01T18:00:00.000Z", 8));
    await store.save(report("1", "2026-12-01T09:00:00.000Z", 2));
    await store.save(report("3", "2026-12-02T09:00:00.000Z", 9));
    await store.save(report("4", "2026-12-01T12:00:00.000Z", 5, "admin"));
    const result = await store.query({ type: "trend", project: "web" });
    expect(result.type === "trend" && result.points.map((p) => [p.day, p.scan.scanId])).toEqual([
      ["2026-12-01", "2"],
      ["2026-12-02", "3"],
    ]);
    const html = await renderHtmlReport(store);
    expect(html).toContain("Adoption, 2026-12-01: 80.0%");
    expect(html).not.toContain("Adoption, 2026-12-01: 20.0%");
    expect(html).toContain("<svg");
  });

  it("escapes every value from reports", async () => {
    const evil = `<img src=x onerror="a('&')">`;
    const bad = report("1", "2026-12-01T10:00:00.000Z", 5, evil);
    bad.findings = [{ rule: evil, severity: "error", file: evil, message: evil, line: 3 }];
    bad.facts = [
      { rule: "r", file: "f", kind: "component", name: evil, count: 2, data: { category: evil, source: evil } },
      { rule: "r", file: "f", kind: "dependency", name: evil, value: evil, count: 1 },
    ];
    await store.save(bad);
    const html = await renderHtmlReport(store);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;a(&#39;&amp;&#39;)&quot;&gt;");
  });

  it("lists components built on the design system only when there are some", async () => {
    const one = report("1", "2026-12-01T10:00:00.000Z", 5);
    one.facts = [{ rule: "r", file: "f", kind: "component", name: "Mine", count: 3, data: { category: "custom" } }];
    await store.save(one);
    expect(await renderHtmlReport(store)).not.toContain("Built on the design system");

    const two = report("2", "2026-12-02T10:00:00.000Z", 5);
    two.facts = [...one.facts, { ...one.facts[0], name: "<Copy>", count: 1, value: "built-on-system" }];
    await store.save(two);
    const html = await renderHtmlReport(store);
    expect(html).toContain("<h2>Built on the design system</h2>");
    expect(html).toContain("<td>25.0%</td><td>1</td>");
    expect(html).toContain("<td>&lt;Copy&gt;</td><td>1</td>");
  });

  it("breaks adoption down by design system when there are several", async () => {
    const use = (category: string, count: number, data: Record<string, string> = {}) =>
      ({ rule: "component-usage", file: "f", kind: "component", name: "B", count, data: { category, ...data } });
    const one = report("1", "2026-12-01T10:00:00.000Z", 5);
    one.facts = [use("ds", 1, { system: "@acme/ui" }), use("custom", 1)];
    await store.save(one);
    expect(await renderHtmlReport(store)).not.toContain("<h2>Design systems</h2>");

    const two = report("2", "2026-12-02T10:00:00.000Z", 5);
    two.facts = [
      use("ds", 1, { system: "@acme/ui", systems: "2" }),
      use("ds", 2, { system: "./components/ui", systems: "2" }),
      use("custom", 1),
      use("ignored", 9),
    ];
    await store.save(two);
    const html = await renderHtmlReport(store);
    expect(html).toContain("<td>web</td><td>./components/ui</td><td>50.0%</td><td>2</td>");
    expect(html).toContain("<td>web</td><td>@acme/ui</td><td>25.0%</td><td>1</td>");
    expect(html).not.toContain("systems: 2");
  });

  it("renders an empty store", async () => {
    const html = await renderHtmlReport(store, { days: 30 });
    expect(html).toContain("No scans yet.");
    expect(html).toContain("No scans in this period.");
    expect(html).not.toContain("<svg");
  });

  it("shows n/a for scores without data", async () => {
    await store.save(report("1", "2026-12-01T10:00:00.000Z", 5));
    expect(await renderHtmlReport(store)).toContain("<td>n/a</td>");
  });

  it("saves through the reporter, relative to the root", async () => {
    const reporter = localReporter(undefined, { project: "web", root: dir });
    await reporter.send(report("1", "2026-12-01T10:00:00.000Z", 5));
    const saved = createLocalStore(join(dir, ".stile", "stile.db"));
    expect(await saved.query({ type: "latest" })).toMatchObject({ projects: [{ scan: { scanId: "1" } }] });
    await saved.close?.();
  });
  it("summarizes each report once, keeping counts by rule", async () => {
    const one = report("1", "2026-12-01T10:00:00.000Z", 5);
    one.findings = [1, 2].map(() => ({ rule: "tokens", severity: "warn" as const, file: "a", message: "m" }));
    await store.save(one);
    summarize(file);
    summarize(file);
    const { DatabaseSync } = (process as any).getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(file);
    const rows = db.prepare("SELECT report FROM summaries").all();
    db.close();
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0].report)).toMatchObject({ rules: { tokens: 2 }, findings: [] });
  });
});
