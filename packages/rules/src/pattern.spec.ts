import { pattern } from "./pattern";
import { runRule } from "./testing";

const options = [
  { id: "no-moment", import: "moment", severity: "error" as const },
  { id: "no-legacy", prop: "Button.legacy", message: "Drop legacy" },
  { id: "no-inline", prop: "style" },
  { id: "no-todo", text: "TODO(" },
];

const run = async (code: string) => (await runRule(pattern, code, { options })).findings;

describe("pattern", () => {
  it("flags imports, props and text with positions", async () => {
    const findings = await run(
      [
        `import moment from "moment";`,
        `export * from "moment/locale/fr";`,
        `const a = require("moment"), b = import("moment");`,
        `import { Button as Btn } from "@acme/ui";`,
        `const x = <Btn legacy><div style={{}} /></Btn>; // TODO(me)`,
      ].join("\n")
    );
    expect(findings.map((f) => [f.data?.["id"], f.line])).toEqual([
      ["no-moment", 1], ["no-moment", 2], ["no-moment", 3], ["no-moment", 3],
      ["no-legacy", 5], ["no-inline", 5], ["no-todo", 5],
    ]);
    expect(findings[0]).toMatchObject({ severity: "error", column: 20 });
    expect(findings[4]).toMatchObject({ message: "Drop legacy", column: 16 });
  });

  it("does not flag look-alikes", async () => {
    expect(
      await run(`import m from "moment-timezone"; const moment = 1; const x = <Link legacy styles="a" />; // TODO later`)
    ).toEqual([]);
  });

  it("validates options", () => {
    expect(pattern.validate?.(options)).toEqual([]);
    expect(pattern.validate?.({} as never)).toEqual([]);
    expect(pattern.validate?.({ rules: [] } as never)).toHaveLength(1);
    expect(pattern.validate?.([{ id: "a" }, { import: "x" }, { id: "b", text: 1, imprt: "x", severity: "fatal" }] as never)).toHaveLength(5);
  });
});
