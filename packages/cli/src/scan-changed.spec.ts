import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runScan } from "./commands";

// Many git commands, which are slow on a busy machine
jest.setTimeout(30_000);

describe("stile scan --changed --json", () => {
  let root: string;
  let out: string;

  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" });
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  const line = (n: number) => `export const s${n} = <p style={{ color: "red" }} />;\n`;
  /** runScan leaves stdout redirected, as the process ends after it */
  const run = async (flags: Parameters<typeof runScan>[1], config = "app/stile.config.js") => {
    const { stdout, stderr } = process;
    const writes = [stdout.write, stderr.write] as const;
    out = "";
    stdout.write = ((text: string) => ((out += text), true)) as typeof stdout.write;
    stderr.write = (() => true) as typeof stderr.write;
    try {
      return await runScan(path.join(root, config), flags);
    } finally {
      [stdout.write, stderr.write] = writes;
    }
  };
  const scan = async (flags: Parameters<typeof runScan>[1] = {}) => {
    const code = await run({ changed: true, json: true, ...flags });
    return { code, result: JSON.parse(out) };
  };
  const added = (result: { findings: Array<{ file: string; line: number; added: boolean }> }) =>
    result.findings.map((f) => `${f.file}:${f.line} ${f.added}`).sort();

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-changed-"));
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    git("init", "-q", "-b", "main");
    // Settings of the user that change what a diff looks like
    for (const [key, value] of [["diff.noprefix", "true"], ["diff.interHunkContext", "9"], ["color.ui", "always"]]) {
      git("config", key, value);
    }
    write("app/stile.config.js", `process.stdout.write("noise");
module.exports = { project: "t", include: ["src/**/*"], designSystem: { packages: ["@acme/ui"] },
  rules: { pattern: [{ id: "no-style", prop: "style", message: "no style" }] }, reporters: [["json", { file: "sent.json" }]] };`);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("marks what was added since the commit, in edited, renamed and new files", async () => {
    write("app/src/Edited.tsx", [1, 2, 3, 4, 5].map(line).join(""));
    write("app/src/Same.tsx", line(1));
    write("app/src/Moved.tsx", [1, 2, 3, 4, 5, 6].map(line).join(""));
    write("app/src/Gone.tsx", "export const gone = 1;\n");
    git("add", ".");
    git("commit", "-qm", "one");
    // Line 1 stays, 2 goes, 4 is edited, and a line that looks like a diff header is added
    write("app/src/Edited.tsx", `${line(1)}${line(3)}${line(40)}${line(5)}// @@ -1 +1,99 @@\n`);
    git("mv", "app/src/Moved.tsx", 'app/src/It\'s [a] "new" ü.tsx');
    git("rm", "-q", "app/src/Gone.tsx");
    write("app/src/New.tsx", line(1));
    write("app/src/Staged.tsx", line(1));
    git("add", "app/src/Staged.tsx");

    const { code, result } = await scan();

    expect(code).toBe(0);
    expect(result).toMatchObject({ schemaVersion: 1, partial: true, base: "HEAD", scanned: 4, errors: [] });
    expect(result.scores).toBeUndefined();
    expect(added(result)).toEqual([
      ...[1, 2].map((n) => `src/Edited.tsx:${n} false`),
      "src/Edited.tsx:3 true",
      "src/Edited.tsx:4 false",
      ...[1, 2, 3, 4, 5, 6].map((n) => `src/It's [a] "new" ü.tsx:${n} false`),
      "src/New.tsx:1 true",
      "src/Staged.tsx:1 true",
    ]);
    expect(fs.existsSync(path.join(root, "app/sent.json"))).toBe(false);
  });

  it("is not misled by other files, git settings or attributes", async () => {
    const lib = path.join(root, "app/lib");
    const inLib = (...args: string[]) =>
      execFileSync("git", ["-C", lib, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "pipe" });
    fs.mkdirSync(lib, { recursive: true });
    inLib("init", "-q");
    inLib("commit", "-q", "--allow-empty", "-m", "one");
    write("app/.gitattributes", "*.gen.tsx -diff\n");
    write("app/a.txt", "a\n");
    write("app/src/A.tsx", line(1));
    write("app/src/B.tsx", line(1));
    write("app/src/C.gen.tsx", line(1));
    git("add", ".");
    git("commit", "-qm", "one");
    git("config", "diff.submodule", "log");
    git("config", "diff.autoRefreshIndex", "false");
    git("config", "diff.mnemonicPrefix", "true");
    // A moved submodule, a file with a new date only, and text that looks like git's after other line breaks
    inLib("commit", "-q", "--allow-empty", "-m", "two");
    fs.utimesSync(path.join(root, "app/src/A.tsx"), 1, 1);
    write("app/a.txt", "b\rdiff --git a/x b/x\r+++ b/src/B.tsx\r@@ -1 +1 @@\u2028@@ -1 +1 @@\n");
    write("app/src/B.tsx", line(1) + line(2));
    write("app/src/C.gen.tsx", line(1) + line(2));

    const { result } = await scan();

    const marks = added(result).filter((mark) => !mark.startsWith("src/A.tsx"));
    expect(marks).toEqual(["src/B.tsx:1 false", "src/B.tsx:2 true", "src/C.gen.tsx:1 false", "src/C.gen.tsx:2 true"]);
  });

  it("compares with where the branch left the ref", async () => {
    write("app/src/A.tsx", line(1));
    git("add", ".");
    git("commit", "-qm", "one");
    git("switch", "-qc", "feature");
    write("app/src/A.tsx", line(1) + line(2));
    git("commit", "-qam", "two");
    git("switch", "-q", "main");
    write("app/src/A.tsx", line(0) + line(1));
    git("commit", "-qam", "main moved on");
    git("switch", "-q", "feature");

    const { code, result } = await scan({ changed: "main", failOn: "warn" });

    expect(code).toBe(1);
    expect(result.base).toBe("main");
    expect(added(result)).toEqual(["src/A.tsx:1 false", "src/A.tsx:2 true"]);
  });

  it("prints valid JSON with nothing changed, before the first commit, and for a file it cannot parse", async () => {
    write("app/src/A.tsx", line(1));
    expect(added((await scan()).result)).toEqual(["src/A.tsx:1 true"]);
    git("add", ".");
    git("commit", "-qm", "one");
    expect(await scan()).toMatchObject({ code: 0, result: { scanned: 0, findings: [], errors: [] } });
    write("app/src/broken.css", "a { color: red;");
    const { code, result } = await scan();
    expect(code).toBe(1);
    expect(result.errors).toEqual([expect.objectContaining({ file: "src/broken.css" })]);
  });

  it("prints nothing when it cannot run", async () => {
    for (const [flags, message] of [
      [{ changed: "nope" }, /against "nope"/],
      [{ changed: "" }, /against ""/],
      [{ changed: "--output=x" }, /Not a git ref/],
    ] as const) {
      await expect(run({ json: true, ...flags })).rejects.toThrow(message);
      expect(out).toBe("");
    }
    await expect(run({ json: true, changed: true }, "none.js")).rejects.toThrow();
    expect(out).toBe("");
  });
});

describe("stile scan --json", () => {
  let root: string;
  let out: string;
  let err: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  /** runScan leaves stdout redirected, as the process ends after it */
  const run = async (flags: Parameters<typeof runScan>[1] = {}) => {
    const { stdout, stderr } = process;
    const writes = [stdout.write, stderr.write] as const;
    out = err = "";
    stdout.write = ((text: string) => ((out += text), true)) as typeof stdout.write;
    stderr.write = ((text: string) => ((err += text), true)) as typeof stderr.write;
    try {
      return await runScan(path.join(root, "stile.config.js"), { json: true, ...flags });
    } finally {
      [stdout.write, stderr.write] = writes;
    }
  };

  beforeEach(() => {
    // Not a git repository
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-full-"));
    jest.spyOn(console, "error").mockImplementation((message) => void (err += `${message}\n`));
    write(
      "custom.js",
      `module.exports = () => ({ name: "custom", apiVersion: 1,
  async send() { require("fs").writeFileSync(__dirname + "/custom-sent", ""); } });`
    );
    write(
      "stile.config.js",
      `process.stdout.write("noise");
module.exports = { project: "t", include: ["src/**/*"], designSystem: { packages: ["@acme/ui"] },
  extends: [{ reporters: ["terminal"] }],
  rules: { pattern: [{ id: "no-style", prop: "style", message: "no style" }] },
  reporters: ["store", ["json", { file: "sent.json" }], ["http", { url: "http://127.0.0.1:9" }], "./custom.js"] };`
    );
    write("src/A.tsx", `export const a = <p style={{ color: "red" }} />;\n`);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("prints the whole scan, and saves and sends nothing", async () => {
    const fetch = jest.spyOn(global, "fetch");
    const before = fs.readdirSync(root, { recursive: true }).sort();

    expect(await run()).toBe(0);

    const result = JSON.parse(out);
    expect(Object.keys(result)).toEqual(["schemaVersion", "partial", "scanned", "scores", "counts", "findings", "errors"]);
    expect(result).toMatchObject({ schemaVersion: 1, partial: false, scanned: 1, counts: { files: 1 }, errors: [] });
    expect(result.scores).toHaveProperty("overall");
    expect(result.findings).toEqual([expect.objectContaining({ file: "src/A.tsx", line: 1 })]);
    expect(result.findings[0]).not.toHaveProperty("added");
    expect(err).toContain("noise");
    expect(err).toContain("Preset reporters not used: terminal");
    expect(fs.readdirSync(root, { recursive: true }).sort()).toEqual(before);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("exits 1 for --fail-on and for a file it cannot parse", async () => {
    expect(await run({ failOn: "warn" })).toBe(1);
    expect(JSON.parse(out).findings).toHaveLength(1);
    write("src/broken.css", "a { color: red;");
    expect(await run()).toBe(1);
    expect(JSON.parse(out).errors).toEqual([expect.objectContaining({ file: "src/broken.css" })]);
  });
});
