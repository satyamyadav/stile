import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runInit } from "./init";

describe("stile init", () => {
  let root: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  const config = () => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    runInit(root, ["@acme/ui"]);
    return fs.readFileSync(path.join(root, "stile.config.js"), "utf-8");
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-init-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("finds React in a workspace and scans the folders that use it", () => {
    write("package.json", `{ "name": "mono" }`);
    write("pnpm-workspace.yaml", "packages:\n  - apps/*\n");
    write("apps/web/package.json", `{ "dependencies": { "react": "19" } }`);
    write("apps/web/src/index.tsx", "");
    write("apps/api/package.json", `{}`);

    const text = config();

    expect(text).toContain(`extends: ["@stile/preset-react"]`);
    expect(text).toContain(`include: ["apps/web/src/**/*.{ts,tsx,js,jsx,css,scss,sass,less}"]`);
  });

  it("scans src when the root uses React", () => {
    write("package.json", `{ "dependencies": { "react": "19" } }`);
    write("src/App.tsx", "");
    expect(config()).toContain(`include: ["src/**/*"]`);
  });

  it("finds the source folders when there is no src", () => {
    write("package.json", `{ "dependencies": { "react": "19" } }`);
    write("app/page.tsx", "");
    write("components/ui/button.tsx", "");
    write("styles/globals.css", "");
    write("public/sw.js", "");
    write("content/post.mdx", "");
    write("next.config.js", "");
    expect(config()).toContain(`include: ["{app,components,styles}/**/*.{ts,tsx,js,jsx,css,scss,sass,less}"]`);
  });

  it("adds an active http reporter for a server", () => {
    write("package.json", `{ "name": "n" }`);
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    runInit(root, [], true);
    expect(fs.readFileSync(path.join(root, "stile.config.js"), "utf-8")).toContain(
      `\n    ["http", { url: "http://127.0.0.1:3001", token: process.env.STILE_TOKEN, optional: true }],`
    );
  });

  it("skips a folder it cannot open, and takes the module type from the folder above", () => {
    write("package.json", `{ "type": "module" }`);
    write("web/app/page.tsx", "");
    write("web/locked/a.ts", "");
    fs.chmodSync(path.join(root, "web/locked"), 0o000);
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      runInit(path.join(root, "web"), ["@acme/ui"]);
    } finally {
      fs.chmodSync(path.join(root, "web/locked"), 0o755);
    }
    expect(fs.readFileSync(path.join(root, "web/stile.config.js"), "utf-8")).toMatch(/^export default/);
  });

  it("does not write through a link that points nowhere", () => {
    fs.symlinkSync(path.join(root, "elsewhere.js"), path.join(root, "stile.config.js"));
    expect(() => runInit(root, [])).toThrow("already exists");
    expect(fs.existsSync(path.join(root, "elsewhere.js"))).toBe(false);
  });

  it("writes the default rules without React", () => {
    write("package.json", `{ "name": "plain" }`);
    const text = config();
    expect(text).not.toContain("preset-react");
    expect(text).toContain(`"component-usage": {}`);
    // Writing these as false would switch off the rules of a shared preset
    for (const rule of ["pattern", "deprecated", "structure"]) expect(text).toMatch(new RegExp(`// ${rule}: [\\[{]`));
    expect(text).not.toMatch(/(pattern|deprecated|structure): false/);
  });
});
