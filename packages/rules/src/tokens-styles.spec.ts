import { cssLoader } from "@stile/loaders";
import { Token } from "@stile/types";
import { tokensRule } from "./tokens";
import { runRule } from "./testing";

const tokens: Token[] = [
  { name: "color.primary.main", type: "color", value: "#0055ff" },
  { name: "color.grey.800", type: "color", value: "#1c252e" },
  { name: "color.accent", type: "color", value: "hsl(var(--accent))", aliases: ["token.colorBrand", "$brand"] },
  { name: "color.bg-emphasis", type: "color", value: "#eeeeee" },
  { name: "spacing.md", type: "spacing", value: "16px" },
  { name: "radius.lg", type: "radius", value: "8px" },
];

const source = (code: string, packages: string[] = ["@mui/material"]) =>
  runRule(tokensRule, code, { designSystem: { tokens, packages } });
const sheet = async (content: string, path = "a.scss") =>
  runRule(tokensRule, content, {
    path,
    designSystem: { tokens },
    input: await cssLoader.load({ path, absolutePath: `/project/${path}`, content }),
  });

type Result = Awaited<ReturnType<typeof source>>;
const flagged = ({ findings }: Result) => findings.map((f) => f.data?.["value"]);
const used = ({ facts }: Result) => facts.filter((f) => f.data?.["status"] === "token").map((f) => f.value);
const mui = `import { Box, Badge } from "@mui/material";\n`;

describe("stylesheets", () => {
  it("flags hardcoded values with their positions", async () => {
    const { findings } = await sheet("/* a */\n.a {\n  color: #0055ff;\n  .b { margin: 0 16px; font-size: 13px }\n}\n@media print { c { border-radius: 8px; } }");
    expect(findings.map((f) => [f.data?.["value"], f.line, f.column])).toEqual([
      ["#0055ff", 3, 10], ["16px", 4, 18], ["13px", 4, 35], ["8px", 6, 35],
    ]);
    expect(findings[0].message).toBe('Hardcoded color "#0055ff"; use token color.primary.main');
  });

  it("leaves definitions, comments, URLs, strings and computed colors alone", async () => {
    const result = await sheet([
      ":root { --x: #fff; } $y: 4px; @z: red; $map: (a: #000, b: 2px);",
      "// color: red",
      'a { content: "red"; background: url(/red.png); color: hsl(var(--x)); border-color: rgba($black, 0.5); fill: @red; }',
      "b { color: var(--unknown, #000); width: 100px; margin: 0 auto; }",
    ].join("\n"));
    expect(result.findings).toEqual([]);
    expect(used(result)).toEqual([]);
  });

  it("counts variables, aliases and @apply", async () => {
    const result = await sheet([
      "a { color: var(--color-primary-main); background: var(--primary, #000); fill: hsl(var(--accent) / 50%); }",
      "b { color: $brand; padding: var(--spacing-md); }",
      "c { @apply bg-primary bg-red-500; }",
    ].join("\n"));
    expect(used(result)).toEqual([
      "color.primary.main", "color.primary.main", "color.accent", "color.accent", "spacing.md", "color.primary.main",
    ]);
    expect(flagged(result)).toEqual(["bg-red-500"]);
  });
});

describe("Tailwind classes", () => {
  it.each<[string, string, string[]]>([
    ["arbitrary values", `<a className="text-[#5B93F9] p-[13px] rounded-[3px] text-[11px] hover:!bg-[rgb(0,0,0)]/50" />`, ["#5B93F9", "13px", "3px", "11px", "rgb(0,0,0)"]],
    ["palette colors, but not black or white", `<a class="dark:bg-red-500 text-white bg-black/50 border-t-zinc-200/50" />`, ["bg-red-500", "border-t-zinc-200"]],
    ["class helpers", `<a className={cn("p-[1px]", on && "p-[2px]", { "p-[3px]": on }, [on ? "p-[4px]" : "p-[5px]"], \`p-[6px] \${x}\`)} />`, ["1px", "2px", "3px", "4px", "5px", "6px"]],
    ["cva", `cva("p-[1px]", { variants: { size: { sm: "p-[2px]" } }, compoundVariants: [{ size: "bg-red-500", class: "p-[3px]" }], defaultVariants: { size: "bg-red-500" } })`, ["1px", "2px", "3px"]],
  ])("flags %s", async (_, code, expected) => {
    expect(flagged(await source(code))).toEqual(expected);
  });

  it("counts theme classes, variables and the spacing scale", async () => {
    const result = await source(`<a className="bg-primary text-grey-800 bg-emphasis p-4 -mt-0.5 rounded-lg w-[13px] text-[var(--accent)] bg-[theme(colors.primary)]" />`);
    expect(used(result)).toEqual([
      "color.primary.main", "color.grey.800", "color.bg-emphasis", "p-4", "mt-0.5", "radius.lg", "color.accent", "color.primary.main",
    ]);
    expect(result.findings).toEqual([]);
  });

  it("does not read other strings as classes", async () => {
    const result = await source(`const a = "bg-red-500"; t("p-[3px]"); <a title="text-red-500" className={a === "bg-red-500" ? "" : "p-0 m-auto"} />; <b className={\`bg-red-\${n} \${m}-[3px]\`} />`);
    expect(result.facts).toEqual([]);
  });
});

describe("theme references and MUI names", () => {
  it("counts theme objects", async () => {
    const result = await source(`
      const A = styled.div(({ theme }) => ({ ...theme.typography.h6, color: theme.palette.primary.main, padding: theme.spacing(2), borderRadius: theme.shape.borderRadius * 2 }));
      const x = <a style={{ color: token.colorPrimary, background: token.colorBrand, margin: token.paddingMD, fill: theme.vars.palette.grey["800"], stroke: token.colorText }} />;
    `);
    expect(used(result)).toEqual([
      "theme.typography.h6", "color.primary.main", "theme.spacing", "theme.shape.borderRadius",
      "color.primary.main", "color.accent", "spacing.md", "color.grey.800", "token.colorText",
    ]);
    expect(result.findings).toEqual([]);
  });

  it("reads shorthand in sx and design system props", async () => {
    const result = await source(`${mui}<Box p={2} mx={-1} bgcolor="#000" sx={{ pt: 1, borderRadius: 2, color: "grey.800", my: "3px", "& a": { bgcolor: "primary.main" } }} slotProps={{ paper: { sx: { px: 1 } } }} />`);
    expect(flagged(result)).toEqual(["#000", "3px"]);
    expect(used(result)).toEqual([
      "theme.spacing", "theme.spacing", "theme.spacing", "theme.shape.borderRadius", "color.grey.800", "color.primary.main", "theme.spacing",
    ]);
  });

  it("does not read shorthand elsewhere", async () => {
    expect((await source(`const styles = { p: 2, m: "3px" }; <Chart p={2} bgcolor="#000" />`)).facts).toEqual([]);
  });

  it("takes color words on components as variant names", async () => {
    expect(flagged(await source(`${mui}<Badge color="orange" />; <Tag color={on ? "pink" : "#f00"} />; <Card color="rgb(0, 0, 0)" />`))).toEqual(["#f00", "rgb(0, 0, 0)"]);
    expect(flagged(await source(`<font color="orange" />`))).toEqual(["orange"]);
  });
});

describe("class names held elsewhere", () => {
  it.each<[string, string, string[]]>([
    ["variables", `const base = "p-[1px]"; let extra = "p-[2px]"; if (on) extra = "p-[3px]"; extra += " p-[4px]"; <a className={cn(base, extra)} />`, ["1px", "2px", "3px", "4px"]],
    ["objects and arrays", `const map = { a: "p-[1px]", b: { root: "p-[2px]" } }; const list = ["p-[3px]", "p-[4px]"]; <a className={map[key]} />; <b className={map.b.root} />; <c className={list.join(" ")} />`, ["1px", "2px", "3px", "4px"]],
    ["mapped and destructured items", `const items = [{ tone: "bg-red-500" }]; const { tone } = { tone: "p-[1px]" }; <a className={tone} />; items.map((item) => <b className={item.tone} />)`, ["1px", "bg-red-500"]],
    ["functions, state and defaults", `function pick(on) { return on ? "p-[1px]" : "p-[2px]"; } const [size, setSize] = useState("p-[3px]"); setSize("p-[4px]"); function A({ pad = "p-[5px]" }) { return <a className={cn(pick(on), size, pad, \`m-0 \${more}\`)} />; } const more = "p-[6px]";`, ["1px", "2px", "3px", "4px", "5px", "6px"]],
    ["class properties and slots", `const slot = "p-[2px]"; const props = { className: "p-[1px]", classNames: { root: slot } }; <a classNames={{ root: "p-[3px]", item: () => "p-[4px]", list: on ? "p-[5px]" : cn("p-[6px]") }} />; <b classes={{ paper: "p-[7px]" }} />`, ["1px", "2px", "3px", "4px", "5px", "6px", "7px"]],
    ["tv", `import { tv } from "tailwind-variants"; const extra = "p-[8px]"; tv({ base: "p-[1px]", slots: { icon: "p-[2px]" }, variants: { size: { sm: "p-[3px]", md: { icon: "p-[4px]" }, lg: extra } }, compoundVariants: [{ size: "bg-red-500", class: { icon: "p-[5px]" } }], compoundSlots: [{ slots: ["icon"], className: "p-[6px]" }], defaultVariants: { size: "bg-red-500" } })`, ["1px", "2px", "3px", "8px", "4px", "5px", "6px"]],
    ["cva config in a variable", `const config = { variants: { size: { sm: "p-[1px]" } } }; cva("", config)`, ["1px"]],
  ])("flags %s", async (_, code, expected) => {
    expect(flagged(await source(code)).sort()).toEqual([...expected].sort());
  });

  it("leaves strings that do not reach a class position", async () => {
    const result = await source(`
      const unused = "bg-red-500";
      const map = { a: "bg-red-500", b: "p-[1px]" };
      const other = { tone: "p-[2px]" };
      const fragment = "p-[3px]";
      const glue = ["p-[4px]", "x"].join("-");
      function f(value) { return <a className={cn(value, map.c, imported.x, \`w-\${fragment}\`, glue)} />; }
      function g() { const unused = "p-0"; return <a className={unused} />; }
      const recursive = (n) => (n ? recursive(n - 1) : "");
      let loop = "p-0"; loop = loop + " m-0";
      <b className={cn(recursive(2), loop, other.missing)} title={unused} />;
    `);
    expect(result.findings).toEqual([]);
  });

  it("flags sizes only where a spacing token has the value", async () => {
    const code = `<a className="w-[16px] min-h-[16px] -top-[16px] inset-x-[16px] w-[300px] h-[calc(100%-16px)] max-w-[var(--x)] h-[var(--spacing-md)] w-16" />`;
    const result = await source(code);
    expect(flagged(result)).toEqual(["16px", "16px", "16px", "16px"]);
    expect(used(result)).toEqual(["spacing.md"]);
  });
});

describe("font shorthand and nested properties", () => {
  it("reads only the size of font", async () => {
    const result = await source(`
      const a = css\`font: italic 600 14px/20px "Font 2px", serif;\`;
      <a style={{ font: "12px/18px Arial", border: "1px solid red" }} />;
      const styles = { font: { fontSize: 1, family: "x" }, other: { font: 14 }, third: { font: \`bold \${"13px"} serif\` } };
    `);
    expect(flagged(result)).toEqual(["14px", "12px", "red", "1", "13px"]);
    expect(flagged(await sheet("a { font: 600 0.875rem/1.5 var(--font-family); b { font: var(--x)/20px serif; font: inherit } }"))).toEqual(["0.875rem"]);
  });

  it("reads SCSS nested properties", async () => {
    const result = await sheet([
      "a {",
      "  font: { family: serif; size: 12px; }",
      "  margin: 4px {",
      "    left: 8px;",
      "  }",
      "  border: { radius: 3px; }",
      "  &:hover { color: red; }",
      "  b:not(.c) { size: 9px; }",
      "}",
    ].join("\n"));
    expect(flagged(result)).toEqual(["12px", "4px", "8px", "3px", "red"]);
  });

  it("reads indented Sass", async () => {
    const { findings } = await sheet([
      "@use 'sass:map'",
      "$gap: 4px",
      "// color: red",
      "   color: red",
      "/* margin: 1px",
      "   margin: 2px */",
      ".a",
      "  color: #000 // color: red",
      "  font:",
      "    size: 12px",
      "  &:hover",
      "    background: url(//x.png) blue",
      "  padding: $gap /* 3px */",
    ].join("\n"), "a.sass");
    expect(findings.map((f) => [f.data?.["value"], f.line])).toEqual([["#000", 8], ["12px", 10], ["blue", 12]]);
  });
});

describe("theme objects under other names", () => {
  it("counts them", async () => {
    const result = await source(`
      import { theme as t } from "@/styles";
      import design from "../theme";
      import { colors as palette2 } from "./theme";
      function A() {
        const { colors } = useTheme();
        const { palette, spacing: gaps } = useTheme();
        const theme2 = useTheme();
        const { token: antd } = theme.useToken();
        const { primary } = palette;
        return <a style={{ color: colors.primary.main, background: palette.primary.main, fill: t.colors.accent, stroke: theme2.palette.grey[800],
          borderColor: antd.colorBrand, outlineColor: primary.main, caretColor: design.palette.primary.main, accentColor: palette2.accent, gap: gaps.md, margin: theme2.spacing(2) }} />;
      }
      const B = styled.div(({ theme: { palette: p } }) => ({ color: p.primary.main }));
    `);
    expect(used(result)).toEqual([
      "color.primary.main", "color.primary.main", "color.accent", "color.grey.800", "color.accent", "color.primary.main",
      "color.primary.main", "color.accent", "spacing.md", "theme.spacing", "color.primary.main",
    ]);
    expect(result.findings).toEqual([]);
  });

  it("does not take other objects for a theme", async () => {
    const result = await source(`
      const { colors } = useBrand(); const { theme } = useTheme(); import { colors as c } from "chalk";
      <a style={{ color: colors.primary, background: theme, fill: c.accent }} />;
    `);
    expect(result.facts).toEqual([]);
  });
});
