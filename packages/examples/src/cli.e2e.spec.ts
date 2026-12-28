/** Runs the CLI on a copy of the sample app, from a folder outside it (TRD 14). */
import { execFileSync, spawn } from "child_process";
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

  it("reports deprecated components that a shared preset lists, as docs/how-to.md shows", async () => {
    const preset = path.join(project, "node_modules/@acme/stile-preset");
    fs.mkdirSync(preset, { recursive: true });
    fs.writeFileSync(path.join(preset, "index.js"), `module.exports = { rules: { deprecated: { OldButton: "Use Button", severity: "error" } } };`);
    fs.mkdirSync(path.join(project, "src"), { recursive: true });
    fs.writeFileSync(path.join(project, "src/Old.tsx"), `import { OldButton } from "@acme/ui";\nexport const A = () => <OldButton />;\n`);
    writeConfig({
      project: "web",
      extends: ["@acme/stile-preset"],
      designSystem: { packages: ["@acme/ui"] },
      reporters: ["json"],
    });

    const { status, output } = await stile(["scan", "-c", config()]);

    expect([status, output]).toEqual([0, expect.any(String)]);
    expect(readReport().findings).toEqual([
      expect.objectContaining({ rule: "deprecated", severity: "error", message: "OldButton is deprecated: Use Button", file: "src/Old.tsx", line: 2 }),
    ]);
  });

  it("scores icon-only controls from a shared preset, and leaves compliance alone unless warned", async () => {
    const preset = path.join(project, "node_modules/@acme/stile-preset");
    fs.mkdirSync(preset, { recursive: true });
    fs.writeFileSync(path.join(preset, "index.js"), `module.exports = {
      rules: { a11y: { iconOnly: { IconButton: {} } } },
      scoring: { custom: { accessibility: { rules: ["a11y"], checks: true } } },
    };`);
    fs.mkdirSync(path.join(project, "src"), { recursive: true });
    fs.writeFileSync(path.join(project, "src/Icons.tsx"), `import { IconButton } from "@acme/ui";
export const A = () => <><IconButton /><IconButton aria-label="Close" /></>;
`);
    const settings = {
      project: "web",
      include: ["src/Icons.tsx"],
      designSystem: { packages: ["@acme/ui"] },
      reporters: ["json"],
    };
    const scan = async (extra: object) => {
      writeConfig({ ...settings, ...extra });
      const { status, output } = await stile(["scan", "-c", config()]);
      expect([status, output]).toEqual([0, expect.any(String)]);
      return readReport();
    };

    const off = await scan({ rules: { "component-usage": {} } });
    const on = await scan({ extends: ["@acme/stile-preset"], rules: { "component-usage": {} } });
    expect(on.scores).toEqual({ ...off.scores, custom: { accessibility: 0.5 } });
    expect(on.counts).toEqual({ ...off.counts, infos: 1 });
    expect(on.facts.filter((f: any) => f.kind !== "check")).toEqual(off.facts);
    expect(on.findings).toEqual([expect.objectContaining({ rule: "a11y", severity: "info", line: 2 })]);

    const warned = await scan({
      extends: ["@acme/stile-preset"],
      rules: {
        pattern: [{ id: "no-todo", text: "TODO" }],
        a11y: { iconOnly: { IconButton: {} }, severity: "warn" },
      },
    });
    expect(warned.counts).toMatchObject({ checkedFiles: 1, warnings: 1, penalty: 0.25 });
    expect(warned.scores).toMatchObject({ compliance: 0.75, custom: { accessibility: 0.5 } });
  });

  it("rejects mistakes in a11y options and in a checks score", async () => {
    const problems = async (extra: object, js = "") => {
      writeConfig({ ...base, ...extra });
      fs.appendFileSync(config(), js);
      const { status, output } = await stile(["validate", "-c", config()]);
      expect(status).toBe(1);
      return output;
    };
    const options = await problems({ rules: { a11y: { icons: {} } } });
    expect(options).toContain("a11y.iconOnly is required");
    expect(options).toContain('unknown setting "icons"');
    const scores = await problems(
      { rules: { "component-usage": {} }, scoring: { custom: { a: { rules: ["a11y"], checks: "yes" } } } },
      "\nmodule.exports.scoring.custom.b = { rules: ['a11y'], checks: true, formula: () => 1 };"
    );
    expect(scores).toContain("a.checks must be true or false");
    expect(scores).toContain('use "checks" or "formula"');
  });

  describe("--changed and --fail-on", () => {
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args]);
    const add = (file: string, text: string) => fs.writeFileSync(path.join(project, file), text);
    const red = `export const A = () => <div style={{ color: "#ff0000" }} />;\n`;

    beforeEach(() => {
      writeConfig({
        project: "sample-app",
        include: ["src/**/*.tsx"],
        designSystem: { packages: ["@acme/ui"] },
        rules: { tokens: {} },
        reporters: ["json"],
      });
      fs.mkdirSync(path.join(project, "src"), { recursive: true });
      add("src/Old.tsx", red);
      git("init", "-q");
      git("add", "-A");
      git("commit", "-qm", "base");
    });

    it("scans only changed and new files, and saves nothing", async () => {
      add("src/New Screen.tsx", red);

      const { status, output } = await stile(["scan", "-c", config(), "--changed"]);

      expect(status).toBe(0);
      expect(output).toContain("src/New Screen.tsx");
      expect(output).not.toContain("src/Old.tsx");
      expect(fs.existsSync(path.join(project, "stile-report.json"))).toBe(false);
    });

    it("compares with a ref, and fails at the given severity", async () => {
      git("checkout", "-qb", "feature");
      add("src/New.tsx", red);
      git("add", "-A");
      git("commit", "-qm", "change");
      const args = ["scan", "-c", config(), "--changed", "HEAD~1", "--fail-on"];

      expect((await stile([...args, "warn"])).status).toBe(1);
      expect((await stile([...args, "error"])).status).toBe(0);
    });

    it("treats every file as changed before the first commit", async () => {
      fs.rmSync(path.join(project, ".git"), { recursive: true, force: true });
      git("init", "-q");

      const { output } = await stile(["scan", "-c", config(), "--changed"]);

      expect(output).toContain("src/Old.tsx");
    });

    it("passes when nothing changed", async () => {
      const { status, output } = await stile(["scan", "-c", config(), "--changed", "--fail-on", "info"]);

      expect(status).toBe(0);
      expect(output).toContain("No changed files");
    });

    it("rejects an unknown ref or severity", async () => {
      expect((await stile(["scan", "-c", config(), "--changed", "nope"])).status).toBe(1);
      expect((await stile(["scan", "-c", config(), "--fail-on", "fatal"])).output).toContain("--fail-on must be");
    });
  });

  it("init writes every setting, and the result scans a project without src", async () => {
    const app = path.join(elsewhere, "app-only");
    fs.mkdirSync(path.join(app, "app"), { recursive: true });
    fs.writeFileSync(path.join(app, "package.json"), `{ "name": "n", "dependencies": { "react": "19" } }`);
    fs.writeFileSync(path.join(app, "app/page.tsx"), "export default () => <div />;\n");

    expect((await stile(["init", "-p", app])).status).toBe(0);

    const text = fs.readFileSync(path.join(app, "stile.config.js"), "utf-8");
    const keys = [
      "project", "extends", "include", "exclude", "designSystem", "tokens",
      "loaders", "rules", "plugins", "reporters", "scoring",
    ];
    for (const key of keys) expect(text).toContain(`${key}:`);
    const scan = await stile(["scan", "-c", path.join(app, "stile.config.js")]);
    expect(scan.output).toContain("Files: 2");
    expect(scan.status).toBe(0);
  });

  it("init finds the design system and tokens, so the first scan has both scores", async () => {
    const app = path.join(elsewhere, "tailwind-app");
    const add = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
      fs.writeFileSync(path.join(app, file), text);
    };
    add("package.json", `{ "name": "tw", "dependencies": { "react": "19" } }`);
    add("styles/globals.css", ":root { --primary: 222 47% 11%; }\n");
    add("tailwind.config.js", `module.exports = { theme: { extend: { colors: { primary: "hsl(var(--primary))" } } } };\n`);
    add("components/ui/button.tsx", "export const Button = () => <button />;\n");
    add("components/ui/card.tsx", "export const Card = () => <div />;\n");
    add("app/page.tsx", `import { Button } from "../components/ui/button";\nexport default () => <Button className="bg-primary" />;\n`);

    const init = await stile(["init", "-p", app]);
    expect(init.output).toContain("components/ui");
    expect(init.output).toContain("Created tokens.json");

    const scan = await stile(["scan", "-c", path.join(app, "stile.config.js")]);
    expect(scan.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(path.join(app, "stile-report.json"), "utf-8"));
    expect(report.scores.adoption).toBe(1);
    expect(report.scores.tokens).toBe(1);
  });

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
      expect.objectContaining({ name: "@acme/ui", value: "2.4.0" }),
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
