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
    ["palette colors", `<a class="dark:bg-red-500 text-white border-t-zinc-200/50" />`, ["bg-red-500", "text-white", "border-t-zinc-200"]],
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
