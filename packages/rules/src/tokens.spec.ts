import { Token } from "@stile/types";
import { tokensRule } from "./tokens";
import { runRule } from "./testing";

const tokens: Token[] = [
  { name: "color.primary", type: "color", value: "#0055ff" },
  { name: "color.white", type: "color", value: "#FFFFFF" },
  { name: "spacing.md", type: "spacing", value: "16px" },
  { name: "fontSize.sm", type: "fontSize", value: "0.875rem" },
  { name: "radius.sm", type: "radius", value: "4px" },
];

const run = (code: string) => runRule(tokensRule, code, { designSystem: { tokens } });

const hardcoded = async (code: string) => (await run(code)).findings.map((f) => f.data?.["value"]);
const used = async (code: string) =>
  (await run(code)).facts.filter((f) => f.data?.["status"] === "token").map((f) => f.value);

describe("tokens: flagged", () => {
  it("follows names to the value they hold, once per declaration", async () => {
    const code = `const BRAND = "#123456"; const box = { color: "#00ff00" };
      const a = <div style={box} />; const b = <div style={{ color: BRAND }} />; const c = <div style={{ color: BRAND }} />;
      const D = ({ color = "#654321" }) => <div style={{ color }} />;`;
    expect((await hardcoded(code)).sort()).toEqual(["#00ff00", "#123456", "#654321"]);
  });

  it("reads a very long concatenation in a style and in a class name", async () => {
    const long = Array(20000).fill('"x "').join(" + ");
    const { findings } = await run(`const a = <div style={{ color: ${long} + "#000" }} className={${long}} />;`);
    expect(findings.map((f) => f.data?.["value"])).toEqual(["#000"]);
  });

  it("style objects, naming the matching token with its position", async () => {
    const { findings, facts } = await run(`const x = <div style={{\n  color: "#fff",\n  padding: 16,\n  fontSize: "13px",\n}} />;`);
    expect(findings).toEqual([
      expect.objectContaining({ message: 'Hardcoded color "#fff"; use token color.white', line: 2, column: 11 }),
      expect.objectContaining({ message: 'Hardcoded spacing "16"; use token spacing.md', line: 3, column: 12 }),
      expect.objectContaining({ message: 'Hardcoded fontSize "13px"; no token has this value', line: 4, column: 14 }),
    ]);
    expect(facts.map((f) => [f.name, f.data?.["status"]])).toEqual([
      ["color", "hardcoded"], ["spacing", "hardcoded"], ["fontSize", "hardcoded"],
    ]);
  });

  it("matches a color name with a token written in hex", async () => {
    const { findings } = await run(`const x = <a style={{ color: "White", background: "black" }} />;`);
    expect(findings.map((f) => f.message)).toEqual([
      'Hardcoded color "White"; use token color.white',
      'Hardcoded color "black"; no token has this value',
    ]);
  });

  it.each<[string, string, string[]]>([
    ["shorthands", `const x = <a style={{ margin: "8px 1rem", border: "1px solid red" }} />;`, ["8px", "1rem", "red"]],
    ["conditionals", `const x = <a style={{ color: on ? "red" : hover && "rgba(0, 0, 0, 0.5)", marginTop: on ? -4 : 0 }} />;`, ["red", "rgba(0, 0, 0, 0.5)", "-4"]],
    ["color and size props", `const x = <Box color="#123456" bg={"tomato"} fontSize={12} borderRadius="4px" gap={8} />;`, ["#123456", "tomato", "12", "4px", "8"]],
    ["StyleSheet.create", `const s = StyleSheet.create({ box: { borderTopLeftRadius: 4 } });`, ["4"]],
    ["styled objects", `const A = styled.div({ "&:hover": { backgroundColor: "blue" } }); const B = styled(A)(() => ({ gap: "2px" }));`, ["blue", "2px"]],
    ["typed and named objects", `const a: React.CSSProperties = { color: "red" }; const cardStyle = { padding: { xs: 8 } };`, ["red", "8"]],
    ["var fallbacks are not flagged", `const x = <a style={{ color: "var(--brand, #000)" }} />;`, []],
    ["function arguments", `const x = <a style={{ color: alpha("#000", 0.5) }} />;`, ["#000"]],
  ])("%s", async (_, code, expected) => {
    expect(await hardcoded(code)).toEqual(expected);
  });

  it("CSS templates, with positions", async () => {
    const code = [
      "const A = styled.div<Props>`",
      "  color: #0055ff;",
      "  &:hover { margin: 4px ${gap}px 0; }",
      "  background: ${(p) => (p.on ? 'red' : tokens.color.white)};",
      "`;",
      "const b = css`border-radius: 4px`;",
    ].join("\n");
    const { findings } = await run(code);
    expect(findings.map((f) => [f.data?.["value"], f.line, f.column])).toEqual([
      ["#0055ff", 2, 10],
      ["4px", 3, 21],
      ["red", 4, 33],
      ["4px", 6, 30],
    ]);
    expect(await used(code)).toEqual(["color.white"]);
  });
});

describe("tokens: not flagged", () => {
  it.each([
    ["comments", `// color: #fff\n/* padding: 8px */\nconst a = css\`/* color: red; */\n // margin: 4px\n\`;`],
    ["URLs, hrefs and ids", `const x = <a href="#add" id="#bad" title="red 8px" style={{ backgroundImage: "url(#fade)", background: "url('/red.png')" }} />;`],
    ["neutral values", `const x = <a style={{ margin: "0 auto", padding: 0, color: "inherit", background: "transparent", borderRadius: "50%", gap: "0px", fill: "none" }} />;`],
    ["uncovered properties", `const x = <a style={{ width: 100, zIndex: 10, lineHeight: 1.5, content: "#fff" }} />;`],
    ["ordinary objects and strings", `const user = { color: "red", padding: 8 }; const hex = "#fff";`],
    ["named values", `const x = <Button color="primary" variant="red" spacing={2} />;`],
    ["computed values", `const x = <a style={{ padding: theme.spacing(2), color: props.color }} />; const a = css\`color: \${c}; margin: \${m}px;\`;`],
    ["selectors", `const a = styled.a\`&:hover { text-decoration: none; }\`;`],
  ])("%s", async (_, code) => {
    expect(await hardcoded(code)).toEqual([]);
  });
});

describe("tokens: token use", () => {
  it("counts token paths and variables", async () => {
    const code = `
      const x = <a style={{ color: tokens.color.primary, padding: theme.spacing.md, borderRadius: theme["radius"].sm }} />;
      const y = <a style={{ color: "var(--color-white, #fff)", fontSize: \`\${tokens.fontSize.sm}\`, margin: tokens.spacing.md * 2 }} />;
      const A = styled.div\`padding: \${({ theme }) => theme.spacing.md} var(--spacing-md);\`;
    `;
    expect(await used(code)).toEqual([
      "color.primary", "spacing.md", "radius.sm", "color.white", "fontSize.sm", "spacing.md", "spacing.md", "spacing.md",
    ]);
    expect(await hardcoded(code)).toEqual([]);
  });

  it("ignores unknown paths and references outside styles", async () => {
    expect(await used(`const a = tokens.color.primary; const x = <a style={{ color: tokens.color.nope }} />;`)).toEqual([]);
  });
});
