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
    expect(report.scores).toMatchObject({ compliance: 0.875, adoption: null, tokens: null, overall: 0.875 });
    expect(report.findings).toEqual([expect.objectContaining({ file: "src/a.txt", rule: "todo" })]);
  });

  it("applies the configured severity", async () => {
    write("src/a.txt", "TODO");
    const report = await scan(pipeline({ rules: { todo: { severity: "error" } } }));
    expect(report.scores.compliance).toBe(0);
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

  it("strips credentials from repository URLs", () => {
    expect(stripCredentials("https://user:token@host/repo.git")).toBe("https://host/repo.git");
    expect(stripCredentials("git@host:org/repo.git")).toBe("git@host:org/repo.git");
  });
});
