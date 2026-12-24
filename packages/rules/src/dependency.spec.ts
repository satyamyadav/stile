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

describe("dependency", () => {
  it("records tracked packages only, preferring the installed version", async () => {
    const { facts, findings } = await runRule(dependency, "", { input, options: { track: ["react", "typescript", "vue"] } });
    expect(facts.map((f) => [f.kind, f.name, f.value])).toEqual([
      ["dependency", "react", "18.2.0"],
      ["dependency", "typescript", "~5.9.2"],
    ]);
    expect(findings).toEqual([]);
  });

  it("records nothing when nothing is tracked", async () => {
    expect((await runRule(dependency, "", { input, options: { track: [] } })).facts).toEqual([]);
  });

  it("validates options", () => {
    expect(dependency.validate?.({ track: ["react"] })).toEqual([]);
    expect(dependency.validate?.({} as never)).toHaveLength(1);
    expect(dependency.validate?.({ track: "react" } as never)).toHaveLength(1);
  });
});
