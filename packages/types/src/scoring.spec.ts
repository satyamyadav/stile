import { Fact, Report } from "./contracts";
import { BUILT_ON_SYSTEM, builtOnSystem, runQuery, systemShares, trendReport } from "./aggregate";
import { computeScores, countReport, customScores, emptyCounts } from "./scoring";
import { validateReport } from "./validate";

const finding = (file: string, severity: "info" | "warn" | "error") => ({ rule: "r", file, severity, message: "m" });

function report(project: string, timestamp: string, dsUses: number, customUses: number): Report {
  const counts = { ...emptyCounts(), files: 1, dsUses, customUses };
  return {
    schemaVersion: 1,
    scan: { scanId: `${project}-${timestamp}`, project, timestamp, toolVersion: "1", scoringVersion: "1" },
    findings: [],
    facts: [],
    errors: [],
    counts,
    scores: computeScores(counts),
  };
}

describe("scoring", () => {
  it("matches the worked example in the TRD", () => {
    const scores = computeScores({
      ...emptyCounts(),
      dsUses: 6,
      customUses: 4,
      tokenValues: 8,
      hardcodedValues: 2,
      checkedFiles: 10,
      penalty: 1,
    });
    expect(scores.overall).toBeCloseTo(0.72);
  });

  it("gives n/a without data and reweights the rest", () => {
    expect(computeScores(emptyCounts())).toEqual({ adoption: null, tokens: null, compliance: null, overall: null });
    expect(computeScores({ ...emptyCounts(), dsUses: 1, customUses: 1 }).overall).toBe(0.5);
  });

  it("gives no overall score from compliance alone", () => {
    const counts = { ...emptyCounts(), checkedFiles: 2 };
    expect(computeScores(counts)).toEqual({ adoption: null, tokens: null, compliance: 1, overall: null });
    expect(computeScores({ ...counts, tokenValues: 1 }).overall).toBe(1);
  });

  it("caps the penalty per file and ignores info", () => {
    const counts = countReport(
      { files: 2, checkedFiles: 2 },
      [finding("a", "error"), finding("a", "error"), finding("b", "warn"), finding("b", "info")],
      []
    );
    expect(counts).toMatchObject({ errors: 2, warnings: 1, infos: 1, penalty: 1.25 });
  });
});

describe("queries", () => {
  const reports = [
    report("web", "2026-01-01T08:00:00.000Z", 1, 9),
    report("web", "2026-01-01T09:00:00.000Z", 5, 5),
    report("web", "2026-01-02T09:00:00.000Z", 9, 1),
    report("app", "2026-01-02T09:00:00.000Z", 0, 30),
  ];

  it("takes the latest scan per project and adds counts before scoring", () => {
    const result = runQuery(reports, { type: "latest" });
    expect(result.type === "latest" && result.total.counts).toMatchObject({ dsUses: 9, customUses: 31 });
    expect(result.type === "latest" && result.total.scores.adoption).toBeCloseTo(9 / 40);
  });

  it("takes the latest scan per project per day for trends", () => {
    const result = runQuery(reports, { type: "trend", project: "web" });
    expect(result.type === "trend" && result.points.map((p) => p.counts.dsUses)).toEqual([5, 9]);
  });

  it("validates reports from outside", () => {
    expect(validateReport(reports[0]).problems).toEqual([]);
    expect(validateReport({ ...reports[0], counts: {} }).problems.length).toBeGreaterThan(0);
  });

  it("leaves projects without a score out of that total", () => {
    const bare = report("bare", "2026-01-03T09:00:00.000Z", 0, 100);
    bare.scores = { ...bare.scores, adoption: null };
    const result = runQuery([reports[2], bare], { type: "latest" });
    expect(result.type === "latest" && result.total.scores.adoption).toBeCloseTo(0.9);
  });

  it("rejects dates and severities that would sort or score wrongly", () => {
    const dated = { ...reports[0], scan: { ...reports[0].scan, timestamp: "December 1 2026" } };
    expect(validateReport(dated).problems).toHaveLength(1);
    const severe = { ...reports[0], findings: [{ rule: "r", severity: "bad", file: "a", message: "m" }] };
    expect(validateReport(severe).problems).toHaveLength(1);
  });
});

describe("design system shares", () => {
  const use = (count: number, category: string, system?: string) => ({
    rule: "component-usage", file: "a.tsx", kind: "component", name: "X", value: "x", count,
    data: { category, ...(system && { system }) },
  });

  it("gives each system its part of the uses that count, per scan", () => {
    const react = { rule: "dependency", file: "package.json", kind: "dependency", name: "react", value: "19.0.0", count: 1 };
    const facts = [react, react, use(1, "ds", "radix"), use(3, "ds", "ui"), use(4, "custom"), use(9, "ignored")];
    expect(systemShares(facts.filter((f) => f.kind === "component"))).toEqual({
      systems: [{ system: "ui", uses: 3, share: 0.375 }, { system: "radix", uses: 1, share: 0.125 }],
      several: true,
    });
    const scan = { scanId: "s", project: "web", timestamp: "2026-12-01T10:00:00.000Z", toolVersion: "1", scoringVersion: "a" };
    const counts = emptyCounts();
    const report = { schemaVersion: 1 as const, scan, counts, scores: computeScores(counts), findings: [], facts, errors: [] };
    const result = runQuery([report], { type: "trend" });
    expect(result.type === "trend" && result.points[0].systems?.map((s) => s.system)).toEqual(["ui", "radix"]);
    expect(result.type === "trend" && result.points[0].dependencies).toEqual([{ name: "react", version: "19.0.0" }]);
  });

  it("shares out uses built on the design system without changing scores or trends", () => {
    const use = (name: string, category: string, count: number, value?: string) =>
      ({ rule: "r", file: "f", kind: "component", name, count, data: { category }, ...(value && { value }) });
    const facts = [
      use("Button", "ds", 5),
      use("Copy", "custom", 1, BUILT_ON_SYSTEM),
      use("Copy", "custom", 1, BUILT_ON_SYSTEM),
      use("Mine", "custom", 3),
      use("Fragment", "ignored", 9),
    ];
    expect(builtOnSystem(facts)).toEqual({ share: 0.2, components: [{ name: "Copy", uses: 2 }] });
    expect(builtOnSystem([])).toEqual({ share: 0, components: [] });
    const base = { files: 1, checkedFiles: 1 };
    const without = facts.map((fact) => ({ ...fact, value: undefined }));
    expect(countReport(base, [], facts)).toEqual(countReport(base, [], without));
    const trend = (list: Fact[]) => trendReport({ ...report("p", "2026-12-01T10:00:00.000Z", 1, 1), facts: list });
    expect(trend(facts).facts.map((f) => [f.data, f.count])).toEqual(trend(without).facts.map((f) => [f.data, f.count]));
  });
});

it("gives the same trend from trimmed reports, and counts facts cut by a limit", () => {
  const scan = { scanId: "s", project: "web", timestamp: "2026-12-01T10:00:00.000Z", toolVersion: "1", scoringVersion: "a" };
  const fact = (kind: string, name: string, data: Record<string, string>) => ({ rule: "r", file: "a", kind, name, value: "1", count: 2, data });
  const facts = [fact("component", "A", { category: "ds", system: "ui" }), fact("component", "B", { category: "ds", system: "ui" }), fact("dependency", "react", {}), fact("dependency", "vue", {}), fact("token", "c", {})];
  const report = { schemaVersion: 1 as const, scan, counts: emptyCounts(), scores: computeScores(emptyCounts()), findings: [finding("a", "warn")], facts, errors: [] };
  expect(runQuery([trendReport(report)], { type: "trend" })).toEqual(runQuery([report], { type: "trend" }));
  expect(trendReport(report).facts).toHaveLength(3);
  expect(runQuery([report], { type: "facts", kind: "dependency", limit: 1 })).toMatchObject({ total: 2 });
});

it("adds the config's own scores, and weighs them into overall only when asked", () => {
  const base = { files: 4, checkedFiles: 4 };
  const findings = [finding("a", "error"), { ...finding("b", "error"), rule: "a11y" }];
  const scoring = { custom: { accessibility: { rules: ["a11y"] } } };
  const custom = customScores(base, findings, scoring);
  expect(custom).toEqual({ accessibility: 0.75 });
  const counts = { ...emptyCounts(), ...countReport(base, findings, []), dsUses: 1 };
  expect(computeScores(counts, scoring, custom).overall).toBe(computeScores(counts).overall);
  const weighted = { custom: { accessibility: { rules: ["a11y"], weight: 0.7 } } };
  // adoption 1 at 0.5, compliance 0.5 at 0.2, accessibility 0.75 at 0.7
  expect(computeScores(counts, weighted, custom).overall).toBeCloseTo((0.5 + 0.1 + 0.525) / 1.4);

  const scan = { scanId: "s", project: "web", timestamp: "2026-12-01T10:00:00.000Z", toolVersion: "1", scoringVersion: "a" };
  const report = { schemaVersion: 1 as const, scan, counts, scores: computeScores(counts, scoring, custom), findings, facts: [], errors: [] };
  expect(validateReport(report).problems).toEqual([]);
  const quoted = { ...report, scores: { ...report.scores, custom: { 'a"b': 1 } } };
  expect(validateReport(quoted).problems).toHaveLength(1);
  expect(runQuery([report], { type: "latest" })).toMatchObject({ total: { scores: { custom } } });
});

it("scores a custom \"checks\" score by the checks passed, and leaves the others alone", () => {
  const base = { files: 2, checkedFiles: 2 };
  const check = (status: string, rule = "a11y") => ({ rule, file: "a", kind: "check", name: "X", count: 1, data: { status } });
  const facts = [check("pass"), check("pass"), check("fail"), check("fail", "other")];
  const scoring = { custom: { accessibility: { rules: ["a11y"], checks: true }, plain: { rules: ["r"] } } };
  const findings = [finding("a", "warn")];
  expect(customScores(base, findings, scoring, facts)).toEqual({ accessibility: 2 / 3, plain: 0.875 });
  expect(customScores(base, findings, scoring)).toEqual({ accessibility: null, plain: 0.875 });
  expect(countReport(base, findings, facts)).toEqual(countReport(base, findings, []));
});
