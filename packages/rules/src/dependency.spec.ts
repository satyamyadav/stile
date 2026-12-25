import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as ts from "typescript";
import { walk } from "./ast";
import { dependency } from "./dependency";
import { runRule } from "./testing";

const input = {
  kind: "manifest",
  data: {
    dependencies: [
      { name: "react", field: "dependencies", declared: "^18.0.0", installed: "18.2.0" },
      { name: "typescript", field: "devDependencies", declared: "~5.9.2" },
      { name: "lodash", field: "dependencies", declared: "4" },
      { name: "react", field: "peerDependencies", declared: "*" },
    ],
  },
};

describe("walk", () => {
  it("visits a very deep expression without running out of stack", () => {
    const code = `const s = ${Array(20000).fill('"x"').join(" + ")};`;
    let strings = 0;
    walk(ts.createSourceFile("a.ts", code, ts.ScriptTarget.Latest, true), (node) => {
      if (ts.isStringLiteral(node)) strings++;
    });
    expect(strings).toBe(20000);
  });
});

describe("dependency", () => {
  it("records tracked packages only, preferring the installed version", async () => {
    const { facts, findings } = await runRule(dependency, "", { input, options: { track: ["react", "typescript", "vue"] } });
    expect(facts.map((f) => [f.kind, f.name, f.value])).toEqual([
      ["dependency", "react", "18.2.0"],
      ["dependency", "typescript", "~5.9.2"],
    ]);
    expect(findings).toEqual([]);
  });

  it("tracks design system packages too, named by package, scope or subpath", async () => {
    for (const entry of ["lodash", "lodash/fp"]) {
      const { facts } = await runRule(dependency, "", { input, options: { track: [] }, designSystem: { packages: [entry] } });
      expect(facts.map((f) => f.name)).toEqual(["lodash"]);
    }
  });

  it("records nothing when nothing is tracked", async () => {
    expect((await runRule(dependency, "", { input, options: { track: [] } })).facts).toEqual([]);
  });

  it("reads the manifests of package.json and pnpm workspaces", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-workspaces-"));
    const files = dependency.files as (root: string) => string[];
    try {
      expect(files(root)).toEqual(["package.json"]);
      fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ workspaces: { packages: ["apps/*", "../out"] } }));
      fs.writeFileSync(
        path.join(root, "pnpm-workspace.yaml"),
        "packages:\n  # libraries\n  - 'packages/**'\n  - \"./tools/cli/\"\n  - '!packages/old'\ncatalog:\n  - no\n"
      );
      expect(files(root)).toEqual([
        "package.json",
        "apps/*/package.json",
        "packages/**/package.json",
        "tools/cli/package.json",
        "!packages/old/package.json",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("validates options", () => {
    expect(dependency.validate?.({ track: ["react"] })).toEqual([]);
    expect(dependency.validate?.({} as never)).toHaveLength(1);
    expect(dependency.validate?.({ track: "react" } as never)).toHaveLength(1);
  });
});
