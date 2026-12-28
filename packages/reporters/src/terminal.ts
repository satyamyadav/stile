import chalk from "chalk";
import { API_VERSION, builtOnSystem, Fact, Finding, Report, ReporterFactory, Severity, systemShares } from "@stile/types";

export interface TerminalOptions {
  /** Findings to print before summarising the rest, default 50 */
  maxFindings?: number;
}

/** Components built on the design system to print before summarising the rest */
const MAX_BUILT = 10;

const COLORS: Record<Severity, (text: string) => string> = {
  error: (text) => chalk.red(text),
  warn: (text) => chalk.yellow(text),
  info: (text) => chalk.blue(text),
};

/** Text from scanned files must not be able to drive the terminal */
function clean(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ");
}

function percent(score: number | null): string {
  return score === null ? "n/a" : `${score < 1 ? Math.min(99, Math.round(score * 100)) : 100}%`;
}

function byPosition(a: Finding, b: Finding): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  return (a.line ?? 0) - (b.line ?? 0) || (a.column ?? 0) - (b.column ?? 0);
}

/** Each design system's part of all component uses; none unless there are several */
function designSystemShares(facts: Fact[]): string[] {
  const { systems, several } = systemShares(facts.filter((f) => f.kind === "component"));
  if (!several) return [];
  return systems.map(
    ({ system, share, uses }) => `  ${clean(system)}: ${(share * 100).toFixed(1)}% (${uses} ${uses === 1 ? "use" : "uses"})`
  );
}

function format(report: Report, maxFindings: number): string {
  const lines: string[] = [];
  const sorted = [...report.findings].sort(byPosition);
  let current: string | undefined;

  for (const finding of sorted.slice(0, maxFindings)) {
    if (finding.file !== current) {
      current = finding.file;
      lines.push("", chalk.underline(clean(current)));
    }
    const position = finding.line === undefined ? "-" : `${finding.line}:${finding.column ?? 1}`;
    lines.push(
      `  ${chalk.dim(position.padEnd(8))} ${COLORS[finding.severity](finding.severity.padEnd(5))}  ` +
        `${chalk.dim(clean(finding.rule))}  ${clean(finding.message)}`
    );
  }
  if (sorted.length > maxFindings) lines.push("", `+${sorted.length - maxFindings} more`);

  if (sorted.length) {
    const rules = new Map<string, number>();
    for (const { rule } of sorted) rules.set(rule, (rules.get(rule) ?? 0) + 1);
    lines.push("", chalk.bold("Findings by rule"));
    for (const [rule, count] of [...rules].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
      lines.push(`  ${clean(rule)}: ${count}`);
    }
  }

  if (report.errors.length) {
    lines.push("", chalk.red.bold("Errors"));
    for (const { file, source, message } of report.errors) {
      const where = [file, source && `(${source})`].filter(Boolean).join(" ");
      lines.push(`  ${where ? `${clean(where)}: ` : ""}${clean(message)}`);
    }
  }

  const shares = designSystemShares(report.facts);
  if (shares.length) lines.push("", chalk.bold("Design systems (share of component uses)"), ...shares);

  const built = builtOnSystem(report.facts.filter((f) => f.kind === "component"));
  if (built.components.length) {
    lines.push("", chalk.bold("Your components built on the design system"));
    for (const { name, uses } of built.components.slice(0, MAX_BUILT)) {
      lines.push(`  ${clean(name)}: ${uses} ${uses === 1 ? "use" : "uses"}`);
    }
    if (built.components.length > MAX_BUILT) lines.push(`  +${built.components.length - MAX_BUILT} more`);
  }

  const { scores, counts } = report;
  lines.push(
    "",
    chalk.bold("Scores"),
    `  Adoption:   ${percent(scores.adoption)}`,
    ...(built.components.length
      ? [chalk.dim(`              ${(built.share * 100).toFixed(1)}% more of component uses is built on the design system (not scored)`)]
      : []),
    `  Tokens:     ${percent(scores.tokens)}`,
    `  Compliance: ${percent(scores.compliance)}`,
    ...Object.entries(scores.custom ?? {}).map(([name, score]) => `  ${clean(`${name}:`).padEnd(11)} ${percent(score)}`),
    `  Overall:    ${percent(scores.overall)}`,
    "",
    `Files: ${counts.files} (${counts.checkedFiles} checked)`,
    `Findings: ${counts.errors} errors, ${counts.warnings} warnings, ${counts.infos} infos`
  );
  return `${lines.join("\n")}\n`;
}

export const terminal: ReporterFactory = (options?: TerminalOptions) => {
  const maxFindings = options?.maxFindings ?? 50;
  if (!Number.isInteger(maxFindings) || maxFindings < 0) {
    throw new Error("terminal reporter: maxFindings must be an integer of 0 or more");
  }
  return {
    name: "terminal",
    apiVersion: API_VERSION,
    send: (report) =>
      new Promise<void>((resolve, reject) => {
        process.stdout.write(format(report, maxFindings), (error) => (error ? reject(error) : resolve()));
      }),
  };
};
