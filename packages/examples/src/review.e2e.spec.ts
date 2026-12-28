/** Regressions found in review of 2.0 */
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const cli = path.join(__dirname, "../../cli/bin/stile.js");

jest.setTimeout(60000);

describe("review regressions", () => {
  let project: string;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "stile-review-"));
  });
  afterEach(() => fs.rmSync(project, { recursive: true, force: true }));

  function write(file: string, content: string) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), content);
  }
  function stile(...args: string[]) {
    const result = spawnSync("node", [cli, ...args], { cwd: project, encoding: "utf-8" });
    return { status: result.status, output: result.stdout + result.stderr };
  }
  const config = (value: object) =>
    write("stile.config.js", `module.exports = ${JSON.stringify({ project: "p", reporters: ["json"], ...value })};`);
  const report = () => JSON.parse(fs.readFileSync(path.join(project, "stile-report.json"), "utf-8"));
  const base = { designSystem: { packages: ["@acme/ui"] } };

  it("init writes a config an ES module project can load", () => {
    write("package.json", JSON.stringify({ name: "esm-app", type: "module" }));
    write("src/A.jsx", "export const A = () => null;");
    expect(stile("init", "-d", "@acme/ui").status).toBe(0);
    expect(fs.readFileSync(path.join(project, "stile.config.js"), "utf-8")).toContain("export default");
    expect(stile("validate").status).toBe(0);
  });

  it("validate rejects the placeholder design system of init", () => {
    write("package.json", "{}");
    expect(stile("init").status).toBe(0);
    const { status, output } = stile("validate");
    expect(status).toBe(1);
    expect(output).toContain('still has the placeholder "@your-org/design-system"');
    config({ designSystem: { packages: [] }, rules: { tokens: {} } });
    expect(stile("validate").status).toBe(0);
  });

  it("names the preset reporters that the project's own list replaces", () => {
    write("src/a.ts", "export const a = 1;");
    write("preset.js", `module.exports = { reporters: ["terminal", ["http", { url: "http://127.0.0.1:9" }]] };`);
    config({ ...base, extends: ["./preset.js"], reporters: ["terminal"], rules: { tokens: {} } });
    for (const command of ["validate", "scan"]) {
      const { status, output } = stile(command);
      expect(status).toBe(0);
      expect(output).toContain("Preset reporters not used: http.");
    }
    config({ ...base, extends: ["./preset.js"], reporters: undefined, rules: { tokens: {} } });
    const { status, output } = stile("validate");
    expect(status).toBe(0);
    expect(output).not.toContain("not used");
  });

  it("names the preset rules that the project's config turns off", () => {
    write("src/a.ts", "export const a = 1;");
    write("base.js", `module.exports = { rules: { pattern: [{ id: "x", text: "x" }], tokens: {}, structure: false } };`);
    write("preset.js", `module.exports = { extends: ["./base.js"] };`);
    config({ ...base, extends: ["./preset.js"], rules: { pattern: false, structure: false } });
    for (const command of ["validate", "scan"]) {
      const { status, output } = stile(command);
      expect(status).toBe(0);
      expect(output).toContain("Preset rules turned off: pattern. Your config sets them to false.");
    }
    config({ ...base, extends: ["./preset.js"], rules: { structure: false } });
    expect(stile("validate").output).not.toContain("turned off");
  });

  it.each(["src/legacy", "src/legacy/", "**/legacy", "./src/legacy"])("excludes the folder %s", (pattern) => {
    write("src/a.ts", "export const a = 1;");
    write("src/legacy/old.ts", "export const b = 1;");
    config({ ...base, exclude: [pattern], rules: { "component-usage": {} } });
    expect(stile("scan").status).toBe(0);
    expect(report().counts.files).toBe(1);
  });

  it("does not flag theme scale numbers, and ignores context providers", () => {
    write(
      "src/A.tsx",
      `import { Stack, Box } from "@acme/ui";
const Ctx = createContext(1);
export const A = () => (
  <Ctx.Provider value={1}><Stack gap={4}><Box sx={{ padding: 2, margin: 1 }} /></Stack></Ctx.Provider>
);
export const B = () => <div style={{ padding: 12 }} />;`
    );
    config({ ...base, rules: { "component-usage": {}, tokens: {} } });
    expect(stile("scan").status).toBe(0);
    expect(report().findings).toHaveLength(1);
    expect(report().scores.adoption).toBe(1);
  });

  it("rejects an unknown severity and unknown nested settings", () => {
    config({
      designSystem: { package: ["x"] },
      rules: { tokens: { severity: "warning" } },
      scoring: { weight: {}, penalties: { error: -5 } },
    });
    const { status, output } = stile("validate");
    expect(status).toBe(1);
    for (const text of ["severity must be", "designSystem.package", "scoring.weight", "scoring.penalties.error"]) {
      expect(output).toContain(text);
    }
  });

  it("counts a custom rule without \"checks\" towards compliance", () => {
    write("src/a.ts", "export const a = 1;");
    write(
      "rule.js",
      `module.exports = { name: "r", apiVersion: 1, accepts: ["ts-ast"],
        run(ctx) { ctx.report({ message: "m", severity: "error" }); } };`
    );
    config({ rules: { "./rule.js": {} } });
    expect(stile("scan").status).toBe(0);
    expect(report().scores.compliance).toBe(0);
  });

  it("removes credentials from dependency versions", () => {
    write("src/a.ts", "export const a = 1;");
    write("package.json", JSON.stringify({ dependencies: { lib: "git+https://ci:SECRET@example.invalid/lib.git" } }));
    config({ rules: { dependency: { track: ["lib"] } } });
    expect(stile("scan").status).toBe(0);
    expect(JSON.stringify(report())).not.toContain("SECRET");
  });

  it("rejects a bad --days value", () => {
    config({ ...base, rules: { "component-usage": {} } });
    expect(stile("report", "--days", "1e12").output).toContain("--days must be");
  });
});
