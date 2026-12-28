/** Score formulas (TRD section 7). Shared by scanning and stores. */
import { Counts, Finding, Fact, Scores, ScoringConfig } from "./contracts";

export const DEFAULT_WEIGHTS = { adoption: 0.5, tokens: 0.3, compliance: 0.2 };
export const DEFAULT_PENALTIES = { error: 1, warn: 0.25 };

export function emptyCounts(): Counts {
  return {
    files: 0, checkedFiles: 0, errors: 0, warnings: 0, infos: 0, penalty: 0,
    dsUses: 0, customUses: 0, otherUses: 0, tokenValues: 0, hardcodedValues: 0,
  };
}

export function addCounts(a: Counts, b: Counts): Counts {
  const sum = emptyCounts();
  for (const key of Object.keys(sum) as Array<keyof Counts>) sum[key] = a[key] + b[key];
  return sum;
}

/**
 * Fills the finding and fact counts.
 * Component facts carry data.category: "ds", "custom", "other" or "ignored".
 * Token facts carry data.status: "token" or "hardcoded".
 */
export function countReport(
  base: Pick<Counts, "files" | "checkedFiles">,
  findings: Finding[],
  facts: Fact[],
  config: ScoringConfig = {}
): Counts {
  const penalties = { ...DEFAULT_PENALTIES, ...config.penalties };
  const counts = { ...emptyCounts(), files: base.files, checkedFiles: base.checkedFiles };
  const perFile = new Map<string, number>();

  for (const finding of findings) {
    if (finding.severity === "info") {
      counts.infos++;
      continue;
    }
    if (finding.severity === "error") counts.errors++;
    else counts.warnings++;
    perFile.set(finding.file, (perFile.get(finding.file) ?? 0) + penalties[finding.severity]);
  }
  for (const penalty of perFile.values()) counts.penalty += Math.min(1, penalty);

  for (const fact of facts) {
    if (fact.kind === "component") {
      if (fact.data?.["category"] === "ds") counts.dsUses += fact.count;
      else if (fact.data?.["category"] === "custom") counts.customUses += fact.count;
      else if (fact.data?.["category"] === "other") counts.otherUses += fact.count;
    } else if (fact.kind === "token") {
      if (fact.data?.["status"] === "token") counts.tokenValues += fact.count;
      else if (fact.data?.["status"] === "hardcoded") counts.hardcodedValues += fact.count;
    }
  }
  return counts;
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

/** "custom" holds the values of the config's own scores, which need findings to work out */
export function computeScores(
  counts: Counts, config: ScoringConfig = {}, custom: Record<string, number | null> = {}
): Scores {
  const formulas = {
    adoption: (c: Counts) => ratio(c.dsUses, c.dsUses + c.customUses + c.otherUses),
    tokens: (c: Counts) => ratio(c.tokenValues, c.tokenValues + c.hardcodedValues),
    compliance: (c: Counts) =>
      c.checkedFiles > 0 ? Math.max(0, 1 - c.penalty / c.checkedFiles) : null,
    ...config.formulas,
  };
  const weights = { ...DEFAULT_WEIGHTS, ...config.weights };
  const scores: Scores = {
    adoption: formulas.adoption(counts),
    tokens: formulas.tokens(counts),
    compliance: formulas.compliance(counts),
    overall: null,
    ...(Object.keys(custom).length && { custom }),
  };

  // Compliance alone says nothing about the design system, so it gives no headline score
  if (scores.adoption === null && scores.tokens === null) return scores;

  let total = 0;
  let weightSum = 0;
  for (const key of ["adoption", "tokens", "compliance"] as const) {
    const score = scores[key];
    if (score === null) continue;
    total += score * weights[key];
    weightSum += weights[key];
  }
  for (const [name, score] of Object.entries(custom)) {
    const weight = config.custom?.[name]?.weight ?? 0;
    if (score === null) continue;
    total += score * weight;
    weightSum += weight;
  }
  scores.overall = ratio(total, weightSum);
  return scores;
}

/** What a custom score may be called; dashboards build queries from the name */
export const SCORE_NAME = /^[A-Za-z][\w-]*$/;

/** Each of the config's own scores, from the findings, or the checks, of the rules it names */
export function customScores(
  base: Pick<Counts, "files" | "checkedFiles">, findings: Finding[], config: ScoringConfig, facts: Fact[] = []
): Record<string, number | null> {
  return Object.fromEntries(
    Object.entries(config.custom ?? {}).map(([name, { rules, formula, checks }]) => {
      if (checks) {
        let passed = 0;
        let all = 0;
        for (const { kind, rule, data, count } of facts) {
          if (kind !== "check" || !rules.includes(rule)) continue;
          all += count;
          if (data?.["status"] === "pass") passed += count;
        }
        return [name, ratio(passed, all)];
      }
      const counts = countReport(base, findings.filter((f) => rules.includes(f.rule)), [], config);
      return [name, formula ? formula(counts) : computeScores(counts).compliance];
    })
  );
}
