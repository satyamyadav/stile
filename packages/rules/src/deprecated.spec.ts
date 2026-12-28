import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { deprecated } from "./deprecated";
import { runRule } from "./testing";

const options = { OldButton: "Use Button", "Menu.Legacy": "Use Menu.Item", OldMenu: "Use Menu", "OldMenu.Item": "Use Menu.Item" };

describe("deprecated", () => {
  let root: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-deprecated-"));
    write("src/ui/index.ts", `export * from "./old-button"; export { default as OldMenu } from "./OldMenu";`);
    write("src/ui/old-button.tsx", `export const OldButton = () => <button />; export default OldButton;`);
    write("src/ui/OldMenu/index.tsx", `export default function Menu() { return null; }`);
    write("src/barrel.ts", `export { OldButton as Btn } from "@acme/ui"; export { default as Root } from "@acme/ui/OldButton";`);
    write("src/stars.ts", `export * from "@acme/ui";`);
    write("src/wrapped.ts", `
      import styled from "styled-components";
      import { memo } from "react";
      import { observer } from "mobx-react";
      import { OldButton } from "@acme/ui";
      export const Styled = styled(OldButton)\`margin: 0;\`;
      export const Memo = memo(OldButton);
      export default observer(OldButton);
    `);
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const run = async (code: string, { file = "src/App.tsx", list = options as Record<string, string> } = {}) => {
    const designSystem = { packages: ["@acme/ui"], paths: [path.join(root, "src/ui")], root };
    const { findings, facts } = await runRule(deprecated, code, { designSystem, root, path: file, options: list });
    expect(facts).toEqual([]);
    return findings;
  };
  const found = async (code: string, settings?: Parameters<typeof run>[1]) =>
    (await run(code, settings)).map((f) => f.data?.["component"]);

  it("reports each use at its tag, naming the replacement", async () => {
    expect(await run(`import { OldButton as B } from "@acme/ui";\nconst x = <B></B>;`)).toEqual([
      { message: "OldButton is deprecated: Use Button", line: 2, column: 11, data: { component: "OldButton" } },
    ]);
  });

  it("goes by the name the design system exports, however it is reached", async () => {
    expect(
      await found(`
        import * as UI from "@acme/ui";
        import { Menu } from "@acme/ui";
        import { Btn, Root } from "./barrel";
        import { OldButton } from "./stars";
        import Styled2, { Styled, Memo } from "./wrapped";
        const { Legacy } = Menu;
        const x = <><UI.OldButton /><Legacy /><Menu.Legacy /><Btn /><Root /><OldButton /><Styled /><Memo /><Styled2 /></>;
      `)
    ).toEqual([
      "OldButton", "Menu.Legacy", "Menu.Legacy", "OldButton", "OldButton", "OldButton", "OldButton", "OldButton", "OldButton",
    ]);
  });

  it("names a default import after its file or folder, and the root after the tag", async () => {
    expect(
      await found(`
        import A from "@acme/ui/OldButton";
        import B from "@acme/ui/dist/OldButton/index.js";
        import C from "./ui/old-button";
        import D from "./ui/OldMenu";
        import E from "@acme/ui/oldButton";
        import F from "@acme/ui/old_button";
        import OldButton from "@acme/ui";
        const x = <><A /><B /><C /><D /><E /><F /><OldButton /></>;
      `)
    ).toEqual(["OldButton", "OldButton", "OldButton", "OldMenu", "OldButton", "OldButton", "OldButton"]);
  });

  it("covers members of a listed name, the most specific entry first", async () => {
    expect(
      await found(`
        import { OldMenu, Menu } from "@acme/ui";
        const x = <><OldMenu.Trigger /><OldMenu.Item /><Menu /><Menu.Item /></>;
      `)
    ).toEqual(["OldMenu", "OldMenu.Item"]);
  });

  it.each([
    `const x = <Box as={OldButton} />;`,
    `const x = createElement(OldButton);`,
    `const x = forwardRef(OldButton);`,
    `const x = withTheme(OldButton);`,
    `const x = flag ? OldButton : Other;`,
    `const x = { button: OldButton };`,
    ``,
  ])("reports an import with no tag once, at its binding: %s", async (code) => {
    expect(await run(`import { OldButton } from "@acme/ui";\n${code}`)).toEqual([
      { message: "OldButton is deprecated: Use Button", line: 1, column: 10, data: { component: "OldButton" } },
    ]);
  });

  it("reports default and renamed imports with no tag, one per component", async () => {
    expect(
      await found(`
        import A from "@acme/ui/OldButton";
        import { Btn } from "./barrel";
        import { OldMenu as M } from "@acme/ui";
        export const x = [A, Btn, M];
      `)
    ).toEqual(["OldButton", "OldMenu"]);
  });

  it("leaves an import to the tags that use it, and re-exports and types alone", async () => {
    expect(
      await found(`
        import { OldButton, OldMenu } from "@acme/ui";
        const x = <><OldButton /><OldButton /><OldMenu.Item /><Box as={OldButton} /></>;
      `)
    ).toEqual(["OldButton", "OldButton", "OldMenu.Item"]);
    expect(
      await found(`
        import type { OldButton } from "@acme/ui";
        import { type OldMenu } from "@acme/ui";
        import * as UI from "@acme/ui";
        export { OldButton as B } from "@acme/ui";
      `)
    ).toEqual([]);
    write("src/own.tsx", `export const OldButton = () => null;`);
    expect(await found(`import { OldButton } from "./own"; export const x = OldButton;`)).toEqual([]);
  });

  it("covers the context providers of the design system", async () => {
    const list = { OldTooltip: "Use Tooltip", "Toast.Provider": "Use Toaster", ThemeContext: "Use useTheme" };
    const code = `
      import { OldTooltip, Toast, ThemeContext } from "@acme/ui";
      const x = <><OldTooltip.Provider /><Toast.Provider /><ThemeContext.Consumer /></>;
    `;
    expect(await found(code, { list })).toEqual(["OldTooltip", "Toast.Provider", "ThemeContext"]);
  });

  it("leaves other components alone", async () => {
    write("src/own.tsx", `export const OldButton = () => null;`);
    expect(
      await found(`
        import { OldButton } from "./own";
        import { OldButton as Other } from "other-ui";
        import type { OldMenu } from "@acme/ui";
        import { constructor as C, toString as T } from "@acme/ui";
        const x = <><OldButton /><Other /><OldMenu /><C /><T /></>;
      `)
    ).toEqual([]);
    const inside = `import { OldButton } from "@acme/ui"; const x = <OldButton />;`;
    expect(await found(inside, { file: "src/ui/card.tsx" })).toEqual([]);
  });

  it("accepts names with what to use instead, and says what is wrong", () => {
    const validate = deprecated.validate as (value: unknown) => string[];
    for (const empty of [{}, { severity: "info" }]) {
      expect(validate(empty)).toEqual([expect.stringContaining("deprecated names no components")]);
    }
    expect(validate({ unstable_Foo: "Use Foo", "Menu.Item": "x", severity: "error" })).toEqual([]);
    expect(validate([])).toHaveLength(1);
    expect(validate({ "Old Button": "x", "Menu.": "x", OldMenu: "", OldButton: true })).toHaveLength(4);
  });
});
