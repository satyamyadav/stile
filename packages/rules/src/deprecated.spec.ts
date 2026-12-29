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

  describe("props and values", () => {
    const list = {
      "Button[variant=link]": "Use Link",
      "Button[kind]": "Use variant",
    };
    const scan = (code: string, settings: Record<string, string> = list) =>
      run(`import { Button } from "@acme/ui";\n${code}`, { list: settings });
    /** "certain" or "unclear" for each finding of Button[variant=link] */
    const link = async (attributes: string) =>
      (await scan(`const x = <Button ${attributes} />;`, { "Button[variant=link]": "Use Link" }))
        .map((f) => (f.unclear ? "unclear" : "certain"));
    const kind = async (attributes: string) =>
      (await scan(`const x = <Button ${attributes} />;`, { "Button[kind]": "Use variant" }))
        .map((f) => (f.unclear ? "unclear" : "certain"));

    it("reports at the attribute's line, with config text only", async () => {
      expect(await scan(`const x = <Button\n  variant="link"\n  kind={secret}\n/>;`)).toEqual([
        { message: "Button[variant=link] is deprecated: Use Link", line: 3, column: 3, data: { component: "Button", prop: "variant", value: "link" } },
        { message: "Button[kind] is deprecated: Use variant", line: 4, column: 3, data: { component: "Button", prop: "kind" } },
      ]);
      expect(await scan(`const x = <Button\n  variant={secretVariable}\n/>;`, { "Button[variant=link]": "Use Link" })).toEqual([
        {
          unclear: true,
          message: 'Button[variant=link] may be used here: "variant" can\'t be read',
          line: 3,
          column: 3,
          data: { component: "Button", prop: "variant", value: "link" },
        },
      ]);
    });

    it.each([
      `variant="link"`,
      `variant={"link"}`,
      "variant={`link`}",
      `variant={("link" as const)}`,
      `variant={"link" satisfies string}`,
      `variant={a ? "link" : "solid"}`,
      `variant={a ? "solid" : b ? other : "link"}`,
      `variant={a ? "link" : other}`,
      `variant={a ?? "link"}`,
      `variant={a || "link"}`,
      `variant={a && "link"}`,
      `{...{ variant: "link" }}`,
      `{...(a && { "variant": "link" })}`,
      `{...(a ? { variant: "link" } : {})}`,
      `{...(a ? { variant: "link" } : props)}`,
      `{...{ ...{ variant: "link" } }}`,
      `{...props} variant="link"`,
      `variant="link" {...{ size: "sm" }}`,
      `variant="link" {...(a && { variant: "solid" })}`,
      `variant={other} {...{ variant: "link" }}`,
    ])("is certain for %s", async (attributes) => {
      expect(await link(attributes)).toEqual(["certain"]);
    });

    it.each([
      `variant={other}`,
      "variant={`li${nk}`}",
      `variant={a ? "solid" : other}`,
      `variant={a ?? "solid"}`,
      `variant={pick()}`,
      `{...props}`,
      `variant="link" {...props}`,
      `variant="solid" {...props}`,
      `{...{ variant }}`,
      `{...{ [name]: "link" }}`,
      `{...getProps()}`,
      `{...{ ...props }}`,
      `{...(a && props)}`,
    ])("is unclear for %s", async (attributes) => {
      expect(await link(attributes)).toEqual(["unclear"]);
    });

    it.each([
      ``,
      `variant="solid"`,
      `variant`,
      `variant={null}`,
      `variant={undefined}`,
      `variant={a ? "solid" : "ghost"}`,
      `variant={a && "solid"}`,
      `variant="link" variant="solid"`,
      `variant="link" {...{ variant: "solid" }}`,
      `{...props} variant="solid"`,
      `{...{ size: "sm" }}`,
      `{...(a ? { size: 1 } : undefined)}`,
      `data-variant="link"`,
    ])("finds nothing for %s", async (attributes) => {
      expect(await link(attributes)).toEqual([]);
    });

    it("compares numbers, booleans and a bare prop as text", async () => {
      const values = { "Button[a=2]": "x", "Button[b=-1]": "x", "Button[c=true]": "x", "Button[d=false]": "x", "Button[aria-label=Close me]": "x" };
      const findings = await scan(`const x = <Button a={2} b={-1} c d={false} aria-label="Close me" />;`, values);
      expect(findings.map((f) => f.data?.["value"])).toEqual(["2", "-1", "true", "false", "Close me"]);
    });

    it("counts a written prop for Button[kind], whatever its value", async () => {
      for (const attributes of [`kind`, `kind="a"`, `kind={x}`, `kind={null}`, `kind={<i />}`, `kind="a" {...props}`, `{...{ kind }}`]) {
        expect([attributes, await kind(attributes)]).toEqual([attributes, ["certain"]]);
      }
      for (const attributes of [`{...props}`, `kind={undefined} {...props}`]) {
        expect([attributes, await kind(attributes)]).toEqual([attributes, ["unclear"]]);
      }
      for (const attributes of [``, `kind={undefined}`, `{...{ kind: undefined }}`, `other="kind"`]) {
        expect([attributes, await kind(attributes)]).toEqual([attributes, []]);
      }
    });

    it("reports only the value entry when the prop entry matches too", async () => {
      const both = { "Button[kind]": "Use variant", "Button[kind=a]": "Use primary", "Button[kind=b]": "Use danger" };
      const messages = async (code: string) => (await scan(code, both)).map((f) => f.message.split(" ")[0]);
      expect(await messages(`const x = <Button kind="a" />;`)).toEqual(["Button[kind=a]"]);
      expect(await messages(`const x = <Button kind={c ? "a" : "b"} />;`)).toEqual(["Button[kind=a]", "Button[kind=b]"]);
      expect(await messages(`const x = <Button kind="z" />;`)).toEqual(["Button[kind]"]);
      // One unclear finding per tag and entry
      expect(await messages(`const x = <Button {...props} />;`)).toEqual(["Button[kind]", "Button[kind=a]", "Button[kind=b]"]);
    });

    it("matches the exact component, and only reports a listed component", async () => {
      const settings = { "Menu[x]": "a", "Menu.Item[x]": "b", "OldButton[x]": "c", OldButton: "Use Button" };
      const code = `import { Menu, OldButton } from "@acme/ui";\nconst x = <><Menu x /><Menu.Item x /><Menu.Other x /><OldButton x /></>;`;
      expect((await run(code, { list: settings })).map((f) => f.message)).toEqual([
        "Menu[x] is deprecated: a",
        "Menu.Item[x] is deprecated: b",
        "OldButton is deprecated: Use Button",
      ]);
    });

    it("is unclear for any value of a styled().attrs() component, whose props replace the tag's", async () => {
      write("src/attrs.ts", `import styled from "styled-components"; import { Button } from "@acme/ui"; export const Link = styled(Button).attrs({ variant: "x" })\`\`;`);
      const code = `import { Link } from "./attrs";\nconst x = <><Link />\n<Link variant="link" />\n<Link variant="solid" /></>;`;
      const lines = async (key: string) => (await run(code, { list: { [key]: "x" } })).map((f) => [f.line, f.unclear ?? false]);
      expect(await lines("Button[variant=link]")).toEqual([[2, true], [3, true], [4, true]]);
      expect(await lines("Button[variant]")).toEqual([[2, true], [3, false], [4, false]]);
    });

    const entry = { "Button[variant=link]": "Use Link" };
    const lines = async (code: string, list: Record<string, string> = entry) =>
      (await run(code, { list })).map((f) => [f.line, f.unclear ?? false]);

    it.each([
      `const x = <Box as={Button} />;`,
      `const x = createElement(Button, { variant: "link" });`,
      `const x = { Button };`,
      `const x = { button: Button };`,
      `const { as = Button } = props;`,
      `function f(as = Button) {}`,
    ])("is unclear once, where an import is passed on: %s", async (code) => {
      const file = `import { Button } from "@acme/ui";\n${code}\nconst again = [Button];`;
      expect(await scan(code, entry)).toEqual([
        expect.objectContaining({ unclear: true, line: 2, data: { component: "Button", prop: "variant", value: "link" } }),
      ]);
      expect(await lines(file)).toEqual([[2, true]]);
      // Also with a tag in the same file
      expect(await lines(`${file}\nconst y = <Button variant="link" />;`)).toEqual([[4, false], [2, true]]);
    });

    it("sees an import passed on under another name, or through a namespace", async () => {
      for (const code of [
        `import { Button as B } from "@acme/ui";\nconst x = <Box as={B} />;`,
        `import * as UI from "@acme/ui";\nconst x = <Box as={UI.Button} />;`,
        `import Button from "@acme/ui/Button";\nconst x = <Box as={Button} />;`,
      ]) {
        expect([code, await lines(code)]).toEqual([code, [[2, true]]]);
      }
      expect(await lines(`import { Menu } from "@acme/ui";\nconst x = <Box as={Menu.Item} />;`, { "Menu.Item[x]": "y" })).toEqual([[2, true]]);
      expect(await lines(`import * as UI from "@acme/ui";\nconst x = <><UI.Button /><Box as={UI.Card} /></>;\ntype T = typeof UI.Button;`)).toEqual([]);
    });

    it.each([
      ``,
      `type P = React.ComponentProps<typeof Button>;`,
      `const x: typeof Button = other;`,
      `interface P { as?: typeof Button }`,
      `export type { Button };`,
      `export { Button } from "./other";`,
      `export { other as Button };`,
      `const x = Button.displayName;`,
      `export default Button;`,
      `export { Button };`,
      `export { Button as Old };`,
      `const x = styled(Button)\`color: red\`;`,
      `const x = styled(Button).attrs({ variant: "link" })\`\`;`,
      `const x = React.memo(Button);`,
      `const x = <><Button /><Button></Button></>;`,
      `const x = { Button: 1 };`,
      `interface P { Button: string; Button(): void }`,
      `type Button = string;`,
      `class C { Button = 1; get size() { return 1; } Button() {} }`,
      `enum E { Button }`,
      `const f = (Button: string) => 1;`,
      `const { Button: other } = icons;`,
      `const x = require("@acme/ui").Button;`,
    ])("leaves an import that is not passed on: %s", async (code) => {
      expect(await scan(code)).toEqual([]);
    });

    it("says what is wrong with a key", () => {
      const validate = deprecated.validate as (value: unknown) => string[];
      expect(validate({ "Button[variant=link]": "x", "Menu.Item[aria-label]": "x", "B[data-x=a b=c]": "x" })).toEqual([]);
      const wrong: Array<[string, string]> = [
        ["Button[variant", "at its end"],
        ["Buttonvariant]", "at its end"],
        ["Button[variant]x", "at its end"],
        ["Button[]", "names no prop"],
        ["Button[=link]", "names no prop"],
        ["Button[variant=]", "empty value"],
        ["Button [variant]", "space"],
        ["Button[ variant]", "space"],
        ["Button[variant =link]", "space"],
        ["Button[variant= link]", "space"],
        ["Button[variant=link ]", "space"],
        [" Button[variant]", "space"],
        ["[variant]", "component name"],
        ["Button[vari ant]", "name a prop"],
        ['Button[variant="link"]', "quotes or braces"],
        ["Button[variant='link']", "quotes or braces"],
        ["Button[variant={link}]", "quotes or braces"],
        ["Button[variant=null]", "unset"],
        ["Button[variant=undefined]", "unset"],
        ["Button[children]", "between tags"],
        ["Button[children=Save]", "between tags"],
      ];
      for (const [key, why] of wrong) {
        expect(validate({ [key]: "x" })).toEqual([expect.stringMatching(new RegExp(why))]);
        expect(validate({ [key]: "x" })[0]).toContain(`"${key}"`);
        expect(validate({ [key]: "x" })[0]).toContain('"Button[variant=link]"');
      }
    });
  });
});
