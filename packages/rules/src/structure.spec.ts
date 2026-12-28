import { globToRegExp } from "./glob";
import { structure } from "./structure";
import { runRule } from "./testing";
import { rules } from "./index";

const options = {
  rules: [
    { id: "components", files: "**/*.tsx", mustBeIn: "src/components/**" },
    { id: "hooks", files: "src/**/use*.{ts,tsx}", name: "^use[A-Z]\\w*$", severity: "error" as const },
  ],
};

const ids = async (path: string) => (await runRule(structure, "", { path, options })).findings.map((f) => f.data?.["id"]);

describe("structure", () => {
  it("flags misplaced and badly named files", async () => {
    expect(await ids("src/pages/Home.tsx")).toEqual(["components"]);
    expect(await ids("Root.tsx")).toEqual(["components"]);
    expect(await ids("src/hooks/user-data.ts")).toEqual(["hooks"]);
  });

  it("accepts files that fit, and files no entry matches", async () => {
    expect(await ids("src/components/Button.tsx")).toEqual([]);
    expect(await ids("src/components/forms/Input.tsx")).toEqual([]);
    expect(await ids("src/hooks/useData.ts")).toEqual([]);
    expect(await ids("src/utils/format.ts")).toEqual([]);
  });

  it("converts globs", () => {
    expect(globToRegExp("src/*.ts").test("src/a.ts")).toBe(true);
    expect(globToRegExp("src/*.ts").test("src/a/b.ts")).toBe(false);
    expect(globToRegExp("src/**/a?.ts").test("src/ab.ts")).toBe(true);
    expect(globToRegExp("a.ts").test("aXts")).toBe(false);
  });

  it("validates options", () => {
    expect(structure.validate?.(options)).toEqual([]);
    expect(structure.validate?.({})).toEqual([]);
    expect(structure.validate?.({ rules: "x" } as never)).toHaveLength(1);
    expect(structure.validate?.({ rules: [{ id: "a", files: "*" }, { id: "b", files: "*", name: "(" }] })).toHaveLength(2);
  });
});

describe("rules", () => {
  it("are keyed by name", () => {
    expect(Object.keys(rules)).toEqual(["component-usage", "tokens", "pattern", "dependency", "structure", "deprecated", "a11y"]);
    for (const [key, rule] of Object.entries(rules)) expect([rule.name, rule.apiVersion]).toEqual([key, 1]);
  });
});
