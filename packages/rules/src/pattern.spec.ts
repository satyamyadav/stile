import { pattern } from "./pattern";
import { runRule } from "./testing";

const options = [
  { id: "no-moment", import: "moment", severity: "error" as const },
  { id: "no-legacy", prop: "Button.legacy", message: "Drop legacy" },
  { id: "no-inline", prop: "style" },
  { id: "no-todo", text: "TODO(" },
];

const run = async (code: string, rules: unknown = options) =>
  (await runRule(pattern, code, { options: rules })).findings;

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

  it("flags a plain tag at its name", async () => {
    const findings = await run(
      [`const x = (`, `  <button type="button">`, `    <my-widget/>`, `  </button>`, `);`].join("\n"),
      [{ id: "use-button", element: "button" }, { id: "use-widget", element: "my-widget", severity: "info" }]
    );
    expect(findings).toMatchObject([
      { line: 2, column: 4, message: 'Element "<button>" is not allowed', data: { id: "use-button" } },
      { line: 3, column: 6, message: 'Element "<my-widget>" is not allowed', severity: "info" },
    ]);
  });

  it("does not flag look-alikes of a plain tag", async () => {
    const code = `const a = <><Button/><ui.button/><buttons/><x:button/></>, b = "<button>", c = styled.button; // <button>`;
    expect(await run(code, [{ id: "use-button", element: "button" }])).toEqual([]);
  });

  it("lets the design system use the plain tag, but not the other banned things", async () => {
    const { findings } = await runRule(pattern, `const x = <button style={{}} />;`, {
      options: [{ id: "use-button", element: "button" }, { id: "no-inline", prop: "style" }],
      path: "ui/Button.tsx",
      designSystem: { paths: ["/project/ui"] },
    });
    expect(findings.map((f) => f.data?.["id"])).toEqual(["no-inline"]);
  });

  it("takes only a plain tag name as an element", () => {
    const problems = (element: unknown) => pattern.validate?.([{ id: "a", element }] as never);
    expect(problems("h1")).toEqual([]);
    for (const element of ["Button", "<button>", "ui.button"]) {
      expect(problems(element)).toEqual([
        'pattern[0].element must be a plain tag such as "button"; to ban a component use "import"',
      ]);
    }
    for (const element of ["", 1]) expect(problems(element)).toEqual(["pattern[0].element must be text"]);
  });

  it("validates options", () => {
    expect(pattern.validate?.(options)).toEqual([]);
    expect(pattern.validate?.({} as never)).toEqual([]);
    expect(pattern.validate?.({ rules: [] } as never)).toHaveLength(1);
    expect(pattern.validate?.([{ id: "a" }, { import: "x" }, { id: "b", text: 1, imprt: "x", severity: "fatal" }] as never)).toHaveLength(5);
  });
});
