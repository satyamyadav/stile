import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { a11y, A11yOptions } from "./a11y";
import { runRule } from "./testing";

const options: A11yOptions = { iconOnly: { IconButton: {}, Button: { size: ["icon", "icon-sm"] }, "Menu.Trigger": {} } };

describe("a11y iconOnly", () => {
  let root: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-a11y-"));
    write("src/ui/button.tsx", `export const Button = () => <button />;`);
    write("src/ui/IconButton.tsx", `export default function IconButton() { return <button />; }`);
    write("src/own.tsx", `export const IconButton = () => <button />;`);
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const run = async (code: string, { file = "src/App.tsx", settings = options } = {}) => {
    const designSystem = { packages: ["@acme/ui"], paths: [path.join(root, "src/ui")], root };
    return runRule(a11y, code, { designSystem, root, path: file, options: settings });
  };
  /** "pass", "fail", or "unclear" for the one control of a piece of JSX */
  const verdict = async (jsx: string, settings = options) => {
    const code = `import { Button, IconButton, Menu } from "@acme/ui";\nconst x = ${jsx};`;
    const { findings, facts } = await run(code, { settings });
    expect(findings).toHaveLength(facts.filter((f) => f.data?.["status"] === "fail").length);
    expect(facts.length).toBeLessThan(2);
    return facts[0]?.data?.["status"] ?? "unclear";
  };
  const each = async (expected: string, cases: string[], settings = options) => {
    for (const jsx of cases) expect([jsx, await verdict(jsx, settings)]).toEqual([jsx, expected]);
  };

  it("reports at the tag as info, naming the tag as written", async () => {
    const { findings, facts } = await run(`import { IconButton as B } from "@acme/ui";\nconst x = <B><X /></B>;`);
    expect(findings).toEqual([
      {
        severity: "info", message: "Icon-only <B> has no accessible name. Add aria-label",
        line: 2, column: 11, data: { component: "IconButton" },
      },
    ]);
    expect(facts).toEqual([{ kind: "check", name: "IconButton", data: { status: "fail" } }]);
  });

  it("goes by the exported name: members, default imports and design system paths", async () => {
    const { facts } = await run(`
      import * as UI from "@acme/ui";
      import IconButton from "@acme/ui";
      import Other from "./ui/IconButton";
      import { Button } from "./ui/button";
      const x = <><UI.IconButton /><UI.Menu.Trigger /><IconButton /><Other /><Button size="icon" /></>;
    `);
    expect(facts.map((f) => f.name)).toEqual(["IconButton", "Menu.Trigger", "IconButton", "IconButton", "Button"]);
  });

  it("leaves out look-alikes, other members and the design system's own files", async () => {
    const own = `import { IconButton } from "./own"; import { Menu } from "@acme/ui"; const x = <><IconButton /><Menu.Item /></>;`;
    expect((await run(own)).facts).toEqual([]);
    const inside = `import { IconButton } from "@acme/ui"; const x = <IconButton />;`;
    expect((await run(inside, { file: "src/ui/card.tsx" })).facts).toEqual([]);
  });

  it("takes a control as icon-only only when the props are written out and match", async () => {
    await each("fail", [`<Button size="icon" />`, `<Button size={"icon-sm"} />`]);
    await each("unclear", [`<Button />`, `<Button size="lg" />`, `<Button size={size} />`, `<Button size />`]);
    const both = { iconOnly: { Button: { size: "icon", kind: "ghost" } } };
    await each("unclear", [`<Button size="icon" />`], both);
    await each("fail", [`<Button size="icon" kind="ghost" />`], both);
  });

  it("takes a bare prop or {true} as true", async () => {
    const boolean = { iconOnly: { Button: { hasIconOnly: true as const } } };
    await each("fail", [`<Button hasIconOnly />`, `<Button hasIconOnly={true} />`], boolean);
    await each("unclear", [`<Button />`, `<Button hasIconOnly={false} />`, `<Button hasIconOnly={only} />`], boolean);
  });

  it("lists the label props in the fix", async () => {
    const settings = { ...options, labelProps: ["label", "titleAccess"] };
    const { findings } = await run(`import { IconButton } from "@acme/ui"; const x = <IconButton />;`, { settings });
    expect(findings[0].message).toBe("Icon-only <IconButton> has no accessible name. Add aria-label, label or titleAccess");
  });

  it("does not check a wrapper that sets props with attrs", async () => {
    write("src/wrapped.ts", `
      import styled from "styled-components";
      import { memo } from "react";
      import { IconButton } from "@acme/ui";
      export const Close = styled(IconButton).attrs({ "aria-label": "Close" })\`\`;
      export const Memo = memo(IconButton);
      export default styled(IconButton).attrs({ "aria-label": "Close" })\`\`;
    `);
    const code = `
      import styled from "styled-components";
      import { IconButton } from "@acme/ui";
      import Default, { Close, Memo } from "./wrapped";
      const Local = styled(IconButton).attrs({ "aria-label": "x" })\`\`;
      const x = <><Close /><Local /><Memo /><Default /></>;
    `;
    expect((await run(code)).facts).toHaveLength(1);
  });

  it("finds a name in a prop, in text or further down", async () => {
    await each("pass", [
      `<IconButton aria-label="Close" />`,
      `<IconButton aria-labelledby="id" />`,
      `<IconButton title={t("close")} />`,
      `<IconButton>Close</IconButton>`,
      `<IconButton>{"Close"}</IconButton>`,
      "<IconButton>{`Close ${name}`}</IconButton>",
      `<IconButton>{3}</IconButton>`,
      `<IconButton><X /><span className="sr-only">Close</span></IconButton>`,
      `<IconButton><img alt="Close" /></IconButton>`,
      `<Button size="icon" asChild><a aria-label="Home"><X /></a></Button>`,
      `<IconButton children="Close" />`,
      `<IconButton {...props} aria-label="Close" />`,
      `<IconButton render={<a href="/" aria-label="Home" />} />`,
      `<IconButton icon={<X aria-label="Close" />} />`,
      `<IconButton icon={(<X title="Close" />)} />`,
    ]);
    await each("pass", [`<IconButton label="Close" />`], { ...options, labelProps: ["label"] });
  });

  it("reports only icons, empty names and icon props", async () => {
    await each("fail", [
      `<IconButton />`,
      `<IconButton></IconButton>`,
      `<IconButton><X />{/* close */}</IconButton>`,
      `<IconButton><span><X /></span></IconButton>`,
      `<IconButton><img alt="" /></IconButton>`,
      `<IconButton aria-label="" />`,
      `<IconButton aria-label={" "} />`,
      `<IconButton title={undefined} />`,
      `<IconButton label="Close" />`,
      `<IconButton icon={<X />} />`,
      `<IconButton icon={X} />`,
      `<IconButton children={<X />} />`,
      `<Button size="icon" asChild><a href="/"><X /></a></Button>`,
      `<IconButton>{open ? <X /> : <Y />}</IconButton>`,
      `<IconButton>{open && (<X /> as any)}</IconButton>`,
      `<IconButton><>{null}<X />{false}</></IconButton>`,
      `<TooltipTrigger title="x"><IconButton /></TooltipTrigger>`,
      `<Tooltip tooltipContent="x"><IconButton /></Tooltip>`,
      `<Tooltip title="x"><span><IconButton /></span></Tooltip>`,
      `<IconButton><span aria-hidden="true">&times;</span></IconButton>`,
      `<IconButton><span aria-hidden>x</span></IconButton>`,
      `<IconButton><span hidden={true} title="x">x</span></IconButton>`,
      `<IconButton icon="close" />`,
      `<IconButton icon={<X aria-hidden aria-label="Close" />} />`,
      `<IconButton aria-hidden={false} />`,
      `<IconButton aria-hidden="false" hidden={false} />`,
      `<Dialog.Close render={<IconButton />}><X /></Dialog.Close>`,
      `<A asChild><B asChild><IconButton /></B></A>`,
      `<IconButton render={<a href="/" />} />`,
      `<Menu aria-label="x"><IconButton /></Menu>`,
    ]);
  });

  it("says nothing when the code does not make it clear", async () => {
    await each("unclear", [
      `<IconButton {...props} />`,
      `<Button size="icon" asChild><a {...props}><X /></a></Button>`,
      `<IconButton aria-hidden><X /></IconButton>`,
      `<IconButton hidden />`,
      `<IconButton>{children}</IconButton>`,
      `<IconButton>{t("close")}</IconButton>`,
      `<IconButton>{items.map((i) => <X key={i} />)}</IconButton>`,
      `<IconButton>{open ? <X /> : "Close"}</IconButton>`,
      `<IconButton>{open ? <X /> : label}</IconButton>`,
      `<IconButton children={children} />`,
      `<IconButton><Trans /></IconButton>`,
      `<IconButton><FormattedMessage id="close" /></IconButton>`,
      `<IconButton><VisuallyHidden /></IconButton>`,
      `<IconButton><span dangerouslySetInnerHTML={{ __html: html }} /></IconButton>`,
      `<Tooltip title="x"><IconButton /></Tooltip>`,
      `<Tooltip label="x">{open && <IconButton />}</Tooltip>`,
      `<Tooltip aria-label={name}><IconButton /></Tooltip>`,
      `<Tooltip type="label"><IconButton /></Tooltip>`,
      `<IconButton render={<span />}><X /></IconButton>`,
      `<IconButton render={(props) => <span {...props} />} />`,
      `<Trigger aria-label="Close" render={<IconButton />} />`,
      `<Trigger asChild aria-label="Close"><IconButton /></Trigger>`,
      `<Dialog.Close render={<IconButton />}><X /><span className="sr-only">Close</span></Dialog.Close>`,
      `<Dialog.Close render={<IconButton />}>{children}</Dialog.Close>`,
      `<Dialog.Close render={<IconButton />} {...props} />`,
      `<Trigger asChild {...props}><IconButton /></Trigger>`,
      `<A asChild aria-label="x"><B asChild><IconButton /></B></A>`,
      `<LightTooltip title="Add"><IconButton /></LightTooltip>`,
      `<M.Tooltip label="Add"><IconButton /></M.Tooltip>`,
      `<IconButton aria-hidden={hide} />`,
      `<IconButton><Avatar /></IconButton>`,
      `<IconButton><SrOnly /></IconButton>`,
      `<IconButton><ScreenReader /></IconButton>`,
      `<IconButton><Icon {...props} /></IconButton>`,
    ]);
  });

  it("explains each mistake in its options", () => {
    const check = (value: unknown) => a11y.validate?.(value as A11yOptions);
    expect(check({ ...options, labelProps: ["label"], severity: "warn" })).toEqual([]);
    expect(check([])).toEqual(['a11y options must be an object with "iconOnly"']);
    expect(check({ icons: {} })).toEqual([
      'a11y has an unknown setting "icons"',
      "a11y.iconOnly is required: component names and the props that make them icon-only",
    ]);
    expect(check({ iconOnly: { "a b": {}, A: true, B: { size: [], hasIconOnly: true, other: false } }, labelProps: "label" })).toEqual([
      'a11y.iconOnly: "a b" is not a component name such as "IconButton"',
      "a11y.iconOnly.A must be an object of props, or {} for every use",
      "a11y.iconOnly.B.size must be a text, a list of texts or true",
      "a11y.iconOnly.B.other must be a text, a list of texts or true",
      'a11y.labelProps must be a list of prop names such as ["label"]',
    ]);
  });
});
