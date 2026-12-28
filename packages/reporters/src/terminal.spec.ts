import chalk from "chalk";
import { Finding } from "@stile/types";
import { terminal } from "./terminal";
import { testReport } from "./testReport";

const run = { project: "demo", root: "/tmp" };
const finding = (file: string, line: number, rule = "tokens"): Finding => ({
  file,
  line,
  column: 3,
  rule,
  severity: "warn",
  message: `msg ${file}:${line}`,
});

describe("terminal reporter", () => {
  let output: string;

  beforeEach(() => {
    chalk.level = 0;
    output = "";
    jest.spyOn(process.stdout, "write").mockImplementation((chunk: any, callback?: any) => {
      output += chunk;
      callback?.();
      return true;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it("never rounds a score below 1 up to 100%", async () => {
    await terminal({}, run).send(
      testReport({ scores: { adoption: 0.997, tokens: 1, compliance: null, overall: 0.999 } })
    );
    expect(output).toContain("Adoption:   99%");
    expect(output).toContain("Tokens:     100%");
  });

  it("groups findings by file and counts them by rule", async () => {
    await terminal({}, run).send(
      testReport({
        findings: [finding("b.tsx", 1), finding("a.tsx", 9, "pattern"), finding("a.tsx", 2)],
        errors: [{ file: "c.tsx", source: "ts", message: "bad syntax" }],
        scores: { adoption: 0.5, tokens: 1, compliance: null, overall: 0.756 },
      })
    );
    expect(output).toContain("a.tsx\n  2:3      warn   tokens  msg a.tsx:2\n  9:3      warn   pattern  msg a.tsx:9\n\nb.tsx");
    expect(output).toContain("  tokens: 2\n  pattern: 1");
    expect(output).toContain("c.tsx (ts): bad syntax");
    expect(output).toContain("Adoption:   50%");
    expect(output).toContain("Compliance: n/a");
    expect(output).toContain("Overall:    76%");
    expect(output).toContain("Files: 0 (0 checked)");
  });

  it("shows what is built on the design system next to adoption, and only when there is some", async () => {
    const use = (name: string, count: number, value?: string) =>
      ({ rule: "component-usage", file: "f", kind: "component", name, count, data: { category: "custom" }, ...(value && { value }) });
    await terminal({}, run).send(testReport({ facts: [use("Mine", 8)] }));
    expect(output).not.toContain("built on");
    const built = Array.from({ length: 12 }, (_, i) => use("Copy" + String(i).padStart(2, "0"), 1, "built-on-system"));
    await terminal({}, run).send(testReport({ facts: [use("Mine", 4), ...built] }));
    expect(output).toContain("Your components built on the design system\n  Copy00: 1 use\n");
    expect(output).toContain("  Copy09: 1 use\n  +2 more");
    expect(output).toMatch(/Adoption: .*\n +75\.0% more of component uses is built on the design system \(not scored\)/);
  });

  it("limits the findings listed but counts them all", async () => {
    const findings = Array.from({ length: 53 }, (_, i) => finding("a.tsx", i + 1));
    await terminal(undefined, run).send(testReport({ findings }));
    expect(output).toContain("+3 more");
    expect(output).not.toContain("msg a.tsx:51");
    expect(output).toContain("tokens: 53");
  });

  it("strips control characters from scanned text", async () => {
    const hostile = { ...finding("a.tsx", 1), message: "x\u001b[2Jy" };
    await terminal({}, run).send(testReport({ findings: [hostile] }));
    expect(output).not.toContain("\u001b[2J");
  });

  it("shows each design system's share of component uses when there are several", async () => {
    const use = (category: string, count: number, data: Record<string, string> = {}) => ({
      rule: "component-usage",
      file: "a.tsx",
      kind: "component",
      name: "B",
      count,
      data: { category, ...data },
    });
    const one = use("ds", 1, { system: "@acme/ui" });

    await terminal({}, run).send(testReport({ facts: [one, use("custom", 1)] }));
    expect(output).not.toContain("Design systems");

    const facts = [one, use("ds", 2, { system: "./components/ui" }), use("custom", 1), use("ignored", 9)];
    await terminal({}, run).send(testReport({ facts }));
    expect(output).toContain("  ./components/ui: 50.0% (2 uses)\n  @acme/ui: 25.0% (1 use)\n");

    output = "";
    await terminal({}, run).send(testReport({ facts: [use("ds", 1, { system: "a", systems: "2" })] }));
    expect(output).toContain("  a: 100.0% (1 use)");
  });

  it("rejects a bad maxFindings", () => {
    expect(() => terminal({ maxFindings: -1 }, run)).toThrow("maxFindings");
  });

  it("fails when stdout cannot be written", async () => {
    jest.spyOn(process.stdout, "write").mockImplementation((_: any, callback?: any) => {
      callback(new Error("EPIPE"));
      return false;
    });
    await expect(terminal({}, run).send(testReport())).rejects.toThrow("EPIPE");
  });
});
