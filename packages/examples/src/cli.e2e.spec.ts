/** Runs the CLI on a copy of the sample app, from a folder outside it (TRD 14). */
import { spawn } from "child_process";
import * as fs from "fs";
import * as http from "http";
import { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";

const cli = path.join(__dirname, "../../cli/bin/stile.js");
const fixture = path.join(__dirname, "../fixtures/sample-app");
const expected = JSON.parse(fs.readFileSync(path.join(fixture, "expected.json"), "utf-8"));

jest.setTimeout(60000);

describe("stile CLI", () => {
  let project: string;
  let elsewhere: string;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "stile-app-"));
    elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "stile-cwd-"));
    fs.cpSync(fixture, project, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(elsewhere, { recursive: true, force: true });
  });

  // Asynchronous, so a stub server in this process can answer
  function stile(args: string[], env: Record<string, string> = {}) {
    return new Promise<{ status: number | null; output: string }>((resolve) => {
      const child = spawn("node", [cli, ...args], { cwd: elsewhere, env: { ...process.env, ...env } });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", (status) => resolve({ status, output }));
    });
  }

  const config = () => path.join(project, "stile.config.js");
  const readReport = () => JSON.parse(fs.readFileSync(path.join(project, "stile-report.json"), "utf-8"));
  const writeConfig = (value: object) =>
    fs.writeFileSync(config(), `module.exports = ${JSON.stringify(value)};`);

  const base = {
    project: "sample-app",
    designSystem: { packages: ["@acme/ui"] },
    rules: { "component-usage": {} },
  };

  it("matches the hand-counted results", async () => {
    const { status, output } = await stile(["scan", "-c", config()]);

    expect(output).toContain("Overall");
    expect(status).toBe(0);
    const report = readReport();
    const { findings, scores, dependency, ...counts } = expected;
    expect(report.counts).toMatchObject(counts);
    for (const [name, score] of Object.entries(scores)) {
      expect(report.scores[name]).toBeCloseTo(score as number, 3);
    }
    const key = (f: any) => `${f.file}:${f.line}:${f.rule}`;
    expect(report.findings.map(key).sort()).toEqual(findings.map(key).sort());
    expect(report.facts.filter((f: any) => f.kind === "dependency")).toEqual([
      expect.objectContaining({ name: "react", value: dependency.react }),
    ]);
  });

  it("fails when nothing matches", async () => {
    writeConfig({ ...base, include: ["nowhere/**"] });
    const { status, output } = await stile(["scan", "-c", config()]);
    expect(status).toBe(1);
    expect(output).toContain("No files matched");
  });

  it("reports a failed upload without leaking the token or the report", async () => {
    const server = http.createServer((request, response) => {
      request.resume();
      request.on("end", () => {
        response.statusCode = 401;
        response.end();
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    writeConfig({ ...base, reporters: ["json", ["http", { url, token: "secret-token-value" }]] });

    const { status, output } = await stile(["scan", "-c", config()]);
    server.close();

    expect(status).toBe(1);
    expect(output).toContain("401");
    expect(output).not.toContain("secret-token-value");
    expect(output).not.toContain("PageLayout");
    expect(output).not.toContain("src/");
    expect(readReport().scan.project).toBe("sample-app");
  });

  it("stores scans and builds an HTML report", async () => {
    writeConfig({ ...base, reporters: ["store"] });
    expect((await stile(["scan", "-c", config()])).status).toBe(0);
    expect((await stile(["scan", "-c", config()])).status).toBe(0);

    const output = path.join(elsewhere, "out.html");
    expect((await stile(["report", "-c", config(), "-o", output])).status).toBe(0);
    expect(fs.readFileSync(output, "utf-8")).toContain("sample-app");
  });

  it("init creates a config that scans once the design system is named", async () => {
    fs.rmSync(config());
    expect((await stile(["init", "-p", project, "-d", "@acme/ui"])).status).toBe(0);
    expect((await stile(["validate", "-c", config()])).status).toBe(0);
    expect((await stile(["scan", "-c", config()])).status).toBe(0);
    expect(readReport().counts.dsUses).toBe(expected.dsUses);
  });
});
