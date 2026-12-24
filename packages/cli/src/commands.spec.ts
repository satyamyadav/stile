import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runInit } from "./commands";

jest.mock("./builtins", () => ({ builtins: {}, defaults: {} }));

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
    expect(text).toContain(`include: ["apps/web/src/**/*.{ts,tsx,js,jsx,css,scss,less}"]`);
  });

  it("keeps the preset's folders when the root uses React", () => {
    write("package.json", `{ "dependencies": { "react": "19" } }`);
    expect(config()).not.toContain("include:");
  });

  it("writes the default rules without React", () => {
    write("package.json", `{ "name": "plain" }`);
    const text = config();
    expect(text).not.toContain("preset-react");
    expect(text).toContain(`"component-usage": {}`);
  });
});
