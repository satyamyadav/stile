import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { API_VERSION, Loader, Rule } from "@stile/types";
import { loadConfig } from "./config";
import { Builtins } from "./extensions";
import { stripCredentials } from "./git";
import { createPipeline, deliver, scan } from "./pipeline";
import { readTokens } from "./tokens";

const textLoader: Loader = {
  name: "text",
  apiVersion: API_VERSION,
  load(file) {
    if (file.content.includes("BROKEN")) {
      throw Object.assign(new Error("cannot parse"), { name: "ParseError" });
    }
    return { kind: "text", data: file.content };
  },
};

const todoRule: Rule = {
  name: "todo",
  apiVersion: API_VERSION,
  accepts: ["text"],
  checks: true,
  run(ctx) {
    if (String(ctx.input.data).includes("CRASH")) throw new Error("boom");
    if (String(ctx.input.data).includes("TODO")) ctx.report({ message: "todo", line: 1 });
  },
};

const builtins: Builtins = {
  loaders: { text: textLoader },
  rules: { todo: todoRule },
  plugins: {},
  reporters: {
    ok: () => ({ name: "ok", apiVersion: API_VERSION, send: async () => undefined }),
    bad: () => ({ name: "bad", apiVersion: API_VERSION, remote: true, send: async () => { throw new Error("down"); } }),
  },
  presets: {},
};

const defaults = { loaders: [{ test: /\.txt$/, use: "text" }] };

describe("core", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-core-"));
    fs.mkdirSync(path.join(root, "src/node_modules/dep"), { recursive: true });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const write = (file: string, content: string) => fs.writeFileSync(path.join(root, file), content);

  // A new folder per test, so the module cache never serves an old config
  function pipeline(config: Record<string, unknown> = {}) {
    write("stile.config.js", `module.exports = ${JSON.stringify({ project: "p", rules: { todo: {} }, ...config })};`);
    return createPipeline(loadConfig(path.join(root, "stile.config.js"), builtins, defaults), builtins);
  }

  it("scans relative to the config and skips node_modules", async () => {
    write("src/a.txt", "TODO");
    write("src/b.txt", "fine");
    write("src/node_modules/dep/c.txt", "TODO");

    const report = await scan(pipeline());

    expect(report.counts).toMatchObject({ files: 2, checkedFiles: 2, warnings: 1 });
    expect(report.scores).toMatchObject({ compliance: 0.875, adoption: null, tokens: null, overall: null });
    expect(report.findings).toEqual([expect.objectContaining({ file: "src/a.txt", rule: "todo" })]);
  });

  it("applies the configured severity", async () => {
    write("src/a.txt", "TODO");
    const report = await scan(pipeline({ rules: { todo: { severity: "error" } } }));
    expect(report.scores.compliance).toBe(0);
  });

  it("keeps a finding marked unclear at info, so it never lowers compliance", async () => {
    write("src/a.txt", "TODO");
    const unclear: Rule = { ...todoRule, run: (ctx) => ctx.report({ message: "maybe", severity: "info", data: { unclear: true } }) };
    builtins.rules["unclear"] = unclear;
    const report = await scan(pipeline({ rules: { unclear: { severity: "error" } } }));
    delete builtins.rules["unclear"];
    expect(report.findings).toEqual([expect.objectContaining({ severity: "info" })]);
    expect(report.scores.compliance).toBe(1);
  });

  it("fails when no files match", async () => {
    await expect(scan(pipeline({ include: ["nowhere/**"] }))).rejects.toThrow("No files matched");
  });

  it("fails when a rule throws, naming the rule and file", async () => {
    write("src/a.txt", "CRASH");
    await expect(scan(pipeline())).rejects.toThrow('Rule "todo" on src/a.txt failed: boom');
  });

  it("records files that cannot be parsed", async () => {
    write("src/a.txt", "BROKEN");
    write("src/b.txt", "fine");
    const report = await scan(pipeline());
    expect(report.errors).toEqual([expect.objectContaining({ file: "src/a.txt" })]);
  });

  it("fails when an extension cannot be loaded", () => {
    expect(() => pipeline({ rules: { missing: {} } })).toThrow('Failed to load rule "missing"');
  });

  it("rejects unknown settings and a missing project", () => {
    expect(() => pipeline({ project: "", rootDir: "./src" })).toThrow(/rootDir[\s\S]*project|project[\s\S]*rootDir/);
  });

  it("runs a reporter only for the branches it names", async () => {
    write("src/a.txt", "fine");
    const set = pipeline({ reporters: [["bad", { branches: ["main"] }]] });
    const report = await scan(set);
    report.scan.branch = "feature";
    expect(await deliver(set, report)).toEqual([expect.objectContaining({ skipped: true })]);
    report.scan.branch = undefined;
    expect(await deliver(set, report)).toEqual([expect.objectContaining({ skipped: true })]);
    report.scan.branch = "main";
    expect(await deliver(set, report)).toEqual([expect.objectContaining({ message: "down" })]);
  });

  it("runs every reporter and marks optional failures", async () => {
    write("src/a.txt", "fine");
    const set = pipeline({ reporters: [["bad", { optional: true }], "ok"] });
    const failures = await deliver(set, await scan(set));
    expect(failures).toEqual([{ reporter: "bad", optional: true, message: "down" }]);
  });

  it("reads token files", () => {
    write("tokens.json", JSON.stringify({ color: { brand: { main: { $value: "#fff" } } } }));
    expect(readTokens(path.join(root, "tokens.json"))).toEqual([
      { name: "color.brand.main", type: "color", value: "#fff" },
    ]);
  });

  it("resolves token references and dimensions, and rejects what it cannot read", () => {
    const tokens = (value: object) => {
      write("t.json", JSON.stringify(value));
      return readTokens(path.join(root, "t.json"));
    };
    expect(
      tokens({ spacing: { md: { $value: { value: 16, unit: "px" } }, gap: { $value: "{spacing.md}" } } }).map((t) => t.value)
    ).toEqual(["16px", "16px"]);
    expect(() => tokens({ color: { a: { $value: "{color.b}" }, b: { $value: "{color.a}" } } })).toThrow("points back");
    expect(() => tokens({ color: { a: { $value: "{color.no}" } } })).toThrow("does not exist");
    expect(() => tokens({ color: { a: { $value: {} } } })).toThrow("must be a text");
  });

  it("splits design system paths from packages and reads tsconfig aliases", () => {
    fs.mkdirSync(path.join(root, "src/ui"));
    write("base.json", `{ "compilerOptions": { "paths": { "@/*": ["./src/*"], "exact": ["./src/a.txt"] } } }`);
    write("tsconfig.json", `{ // comment\n "extends": "./base", /* more */ "include": ["src/**/*"], }`);

    const { designSystem } = pipeline({ designSystem: { packages: ["./src/ui", "@/components/ui", "antd"] } }).config;

    expect(designSystem.packages).toEqual(["@/components/ui", "antd"]);
    expect(designSystem.paths).toEqual([path.join(root, "src/ui")]);
    expect(designSystem.aliases).toEqual([
      { prefix: "@/", target: path.join(root, "src") },
      { prefix: "exact", target: path.join(root, "src/a.txt") },
    ]);
  });

  it("follows referenced tsconfig files for aliases", () => {
    write("tsconfig.json", `{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }`);
    write("tsconfig.app.json", `{ "compilerOptions": { "baseUrl": "src", "paths": { "~/*": ["*"] } } }`);
    expect(pipeline().config.designSystem.aliases).toEqual([
      { prefix: "~/", target: path.join(root, "src") },
      { prefix: "", target: path.join(root, "src") },
    ]);
  });

  it("maps workspace packages, their exports and imports, and partial wildcards", () => {
    const manifest = (folder: string, content: object) => {
      fs.mkdirSync(path.join(root, folder), { recursive: true });
      write(`${folder}/package.json`, JSON.stringify(content));
    };
    manifest(".", { name: "mono", workspaces: ["packages/*", "../outside", "!packages/old"] });
    manifest("packages/kit", {
      name: "@acme/kit",
      main: "./dist/index.js",
      imports: { "#lib/*": "./src/lib/*.ts", "#dep": "some-package", "#up": "./../../secret.ts" },
      exports: {
        "./button": { types: "./dist/button.d.ts", "kit-source": "./src/button.tsx" },
        "./*": ["./src/*.ts"],
        "./private": null,
      },
    });
    manifest("packages/old", { name: "old" });
    write("tsconfig.json", `{ "compilerOptions": { "paths": { "@app*": ["./src/app*"], "a/*/b": ["./x/*/y"] } } }`);

    const aliases = pipeline().config.designSystem.aliases ?? [];
    const targets = (prefix: string) =>
      aliases.filter((a) => a.prefix === prefix).map((a) => path.relative(root, a.target));

    expect(targets("@app*")).toEqual(["src/app*"]);
    expect(targets("a/*/b")).toEqual(["x/*/y"]);
    expect(targets("@acme/kit/button")).toEqual(["packages/kit/src/button.tsx", "packages/kit/dist/button.d.ts"]);
    expect(targets("@acme/kit/*")).toEqual(["packages/kit/src/*.ts"]);
    expect(targets("@acme/kit/")).toEqual(["packages/kit", "packages/kit/src"]);
    expect(targets("@acme/kit")).toEqual(["packages/kit", "packages/kit/src", "packages/kit/dist/index.js"]);
    expect(targets("#lib/*")).toEqual(["packages/kit/src/lib/*.ts"]);
    expect([...targets("#dep"), ...targets("#up"), ...targets("@acme/kit/private"), ...targets("old")]).toEqual([]);
    expect(targets("mono/")).toEqual(["", "src"]);
  });

  it("rejects a design system path that does not exist", () => {
    expect(() => pipeline({ designSystem: { packages: ["./missing"] } })).toThrow("path not found: ./missing");
  });

  it("reads a rule's derived extra files, leaving out negated globs", async () => {
    write("src/a.txt", "fine");
    for (const folder of ["libs/one", "libs/old"]) {
      fs.mkdirSync(path.join(root, folder), { recursive: true });
      write(`${folder}/b.txt`, "TODO");
    }
    todoRule.files = () => ["libs/*/b.txt", "!libs/old/b.txt"];
    try {
      const report = await scan(pipeline());
      expect(report.findings.map((f) => f.file)).toEqual(["libs/one/b.txt"]);
    } finally {
      delete todoRule.files;
    }
  });

  it("strips credentials from repository URLs", () => {
    expect(stripCredentials("https://user:token@host/repo.git")).toBe("https://host/repo.git");
    expect(stripCredentials("git@host:org/repo.git")).toBe("git@host:org/repo.git");
  });
});
