import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as ts from "typescript";
import { readTokens } from "@stile/core";
import { tokensRule } from "@stile/rules";
import { FactInput, FindingInput, Token } from "@stile/types";
import { importTokens } from "./import-tokens";

describe("importTokens", () => {
  let root: string;

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  const imported = () => importTokens(root) as { tokens: any; sources: string[] };
  const tokens = (): Token[] => {
    write("out.json", JSON.stringify(imported().tokens));
    return readTokens(path.join(root, "out.json"));
  };
  /** What the tokens rule makes of a component */
  const scan = async (content: string) => {
    const facts: FactInput[] = [];
    const findings: FindingInput[] = [];
    await tokensRule.run(
      {
        file: { path: "src/App.tsx", absolutePath: `${root}/src/App.tsx`, content },
        input: { kind: "ts-ast", data: ts.createSourceFile("App.tsx", content, ts.ScriptTarget.Latest, true) },
        designSystem: { packages: ["@mui/material"], ignore: [], tokens: tokens() },
        report: (finding) => findings.push(finding),
        fact: (fact) => facts.push(fact),
        share: () => undefined,
        use: () => undefined,
      },
      {}
    );
    return { facts: JSON.stringify(facts), findings };
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-import-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const shadcn = () => {
    write("styles/globals.css", `
      @layer base {
        :root {
          --primary: 222 47% 11%; /* brand; */
          --primary-foreground: 210 40% 98%;
          --radius: 0.5rem;
          --font-sans: "Inter";
        }
        .dark { --primary: 210 40% 98%; }
        @media (prefers-color-scheme: dark) { :root { --primary-foreground: 0 0% 0%; } }
      }
    `);
    write("tailwind.config.js", `
      const { fontFamily } = require("tailwindcss/defaultTheme")
      throw new Error("the config must not run");
      module.exports = {
        theme: {
          extend: {
            colors: {
              primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
              computed: makeColor(),
            },
            borderRadius: { lg: \`var(--radius)\`, md: "calc(var(--radius) - 2px)" },
            fontFamily: { sans: ["var(--font-sans)", ...fontFamily.sans] },
          },
        },
      }
    `);
  };

  it("reads a shadcn project", () => {
    shadcn();

    expect(imported()).toEqual({
      tokens: {
        color: {
          primary: { $value: "hsl(222 47% 11%)", $aliases: ["--primary"] },
          "primary-foreground": { $value: "hsl(210 40% 98%)", $aliases: ["--primary-foreground"] },
        },
        radius: {
          lg: { $value: "0.5rem", $aliases: ["--radius"] },
          md: { $value: "calc(0.5rem - 2px)" },
        },
      },
      sources: ["styles/globals.css", "tailwind.config.js"],
    });
  });

  it("names tokens so that classes and variables in code match", async () => {
    shadcn();

    const { facts, findings } = await scan(`
      const a = <div className="bg-primary text-primary-foreground rounded-lg" />;
      const b = <div style={{ color: "var(--primary)", background: "hsl(var(--primary))", borderRadius: "var(--radius)" }} />;
    `);

    for (const name of ["color.primary", "color.primary-foreground", "radius.lg"]) expect(facts).toContain(name);
    expect(findings).toEqual([]);
  });

  it("reads Tailwind 4 theme blocks", () => {
    write("src/app.css", `
      @import "tailwindcss";
      :root { --brand: oklch(0.6 0.2 250); --radius: 8px; --gap-note: "a;b}"; }
      @theme inline {
        --color-*: initial;
        --color-primary: var(--brand);
        --radius-lg: var(--radius);
        --spacing-18: 4.5rem;
        --text-huge: 3rem;
        --text-huge--line-height: 1;
        --shadow-card: 0 1px 2px rgb(0 0 0 / 0.1);
      }
    `);

    expect(imported().tokens).toEqual({
      color: { primary: { $value: "oklch(0.6 0.2 250)", $aliases: ["--color-primary", "--brand"] } },
      radius: { lg: { $value: "8px", $aliases: ["--radius-lg", "--radius"] } },
      spacing: { "18": { $value: "4.5rem", $aliases: ["--spacing-18"] } },
      fontSize: { huge: { $value: "3rem", $aliases: ["--text-huge"] } },
    });
  });

  it("reads a TypeScript config held in a constant", () => {
    write("tailwind.config.ts", `
      import type { Config } from "tailwindcss";
      const colors = { brand: { 500: "#123456" } };
      const config: Config = {
        theme: {
          colors,
          spacing: { 0.5: "2px", 4: 16 },
          extend: { fontSize: { xl: ["2rem", { lineHeight: "1" }] }, borderRadius: { DEFAULT: "4px" } },
        },
      };
      export default config;
    `);

    expect(tokens().map((t) => [t.name, t.value, t.aliases])).toEqual([
      ["fontSize.xl", "2rem", undefined],
      ["radius.DEFAULT", "4px", ["rounded"]],
      ["color.brand-500", "#123456", undefined],
      ["spacing.4", "16", undefined],
      ["spacing.0.5", "2px", ["0.5"]],
    ]);
  });

  it("looks into workspace packages and skips build output", () => {
    write("package.json", `{ "workspaces": ["packages/*"] }`);
    write("packages/ui/package.json", `{ "name": "ui" }`);
    write("packages/ui/src/theme.scss", `// :root { --no: #000 }\n:root { --accent: #f00; }`);
    write("src/dist/out.css", `:root { --built: #000; }`);
    write("src/node_modules/x/x.css", `:root { --dependency: #000; }`);

    expect(imported()).toEqual({
      tokens: { color: { accent: { $value: "#f00", $aliases: ["--accent"] } } },
      sources: ["packages/ui/src/theme.scss"],
    });
  });

  const names = () => tokens().map((t) => `${t.name}=${t.value}`);

  it("reads an MUI theme through imports, aliases and spreads without running it", async () => {
    write("tsconfig.json", `{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }`);
    write("src/theme/config.ts", `
      throw new Error("must not run");
      export const config = { main: "#1877F2", grey: { 800: "#1C252E" } };
    `);
    write("src/theme/palette.ts", `
      import { createPaletteChannel, varAlpha } from "minimal-shared/utils";
      import { config } from "@/theme/config";
      export const grey = createPaletteChannel(config.grey);
      const base = { primary: { main: config.main }, grey, divider: varAlpha(grey["800Channel"], 0.2) };
      export const palette = { light: { ...base, text: { primary: grey[800] } }, dark: { text: { primary: "#fff" } } };
    `);
    write("src/theme/index.ts", `export * from "./palette";`);
    write("src/theme/create-theme.ts", `
      import { createTheme } from "@mui/material/styles";
      import { pxToRem } from "minimal-shared/utils";
      import { palette } from ".";
      let changing = 4;
      const typography = { fontSize: 13, h1: { fontSize: pxToRem(40), ...responsive({ sm: 52 }) }, body1: { fontSize: "1rem" } };
      export const theme = (overrides) => createTheme({
        colorSchemes: { light: { palette: palette.light } },
        typography,
        shape: { borderRadius: 8 },
        spacing: changing,
      }, overrides);
    `);

    expect(names()).toEqual([
      "color.primary.main=#1877F2",
      "color.grey.800=#1C252E",
      "color.text.primary=#1C252E",
      "fontSize.h1=40px",
      "fontSize.body1=1rem",
      "radius.borderRadius=8px",
    ]);
    expect(imported().sources).toEqual(["src/theme/config.ts", "src/theme/create-theme.ts"]);

    const { facts, findings } = await scan(`
      import { Box } from "@mui/material";
      const a = <Box color="primary.main" sx={{ color: "text.primary", typography: "h1", borderRadius: 2 }} />;
      const b = styled("div")(({ theme }) => ({
        color: theme.vars.palette.grey[800],
        borderRadius: theme.shape.borderRadius,
        fontSize: theme.typography.body1.fontSize,
        fontWeight: theme.typography.fontWeightBold,
        outlineColor: "var(--mui-palette-primary-main)",
      }));
    `);
    for (const name of ["color.primary.main", "color.text.primary", "color.grey.800", "fontSize.h1", "fontSize.body1", "radius.borderRadius"]) {
      expect(facts).toContain(`"${name}"`);
    }
    expect(facts.match(/"color\.primary\.main"/g)).toHaveLength(2);
    expect(facts).not.toContain("fontWeight");
    expect(findings).toEqual([]);
  });

  it("reads Ant Design themes", async () => {
    write("src/theme.ts", `
      import type { ThemeConfig } from "antd";
      export const brand = "#00b96b";
      export const light: ThemeConfig = {
        token: { colorPrimary: brand, borderRadius: 6, borderRadiusLG: 8, fontSize: 14, paddingSM: 12, marginSM: 10, wireframe: false },
      };
    `);
    write("src/App.tsx", `
      import { ConfigProvider } from "antd";
      export default () => <ConfigProvider theme={{ token: { colorTextSecondary: "#666", colorBgBase: colorFrom(user) } }} />;
    `);

    expect(names()).toEqual([
      "color.text-secondary=#666",
      "color.primary=#00b96b",
      "radius.base=6px",
      "radius.lg=8px",
      "fontSize.base=14px",
      "spacing.padding-sm=12px",
      "spacing.margin-sm=10px",
    ]);
    const { facts } = await scan(`
      const { token } = theme.useToken();
      const a = <div style={{ color: token.colorTextSecondary, background: token.colorPrimary, borderRadius: token.borderRadiusLG, padding: token.paddingSM }} />;
    `);
    for (const name of ["color.text-secondary", "color.primary", "radius.lg", "spacing.padding-sm"]) {
      expect(facts).toContain(`"${name}"`);
    }
  });

  it("reads Chakra themes of both versions", () => {
    write("src/old.js", `
      import { extendTheme } from "@chakra-ui/react";
      const colors = { brand: { 500: "#123456" } };
      export default extendTheme({ colors, fontSizes: { base: "1rem" }, space: { 0.5: "2px" } });
    `);
    write("src/system.ts", `
      import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react";
      const config = defineConfig({
        theme: {
          tokens: { radii: { md: { value: "6px" } } },
          semanticTokens: { colors: { fg: { DEFAULT: { value: "#111" }, muted: { value: { base: "#666", _dark: "#999" } } }, bg: { value: "{colors.brand.500}" } } },
        },
      });
      export const system = createSystem(defaultConfig, config);
    `);

    expect(names()).toEqual([
      "color.brand.500=#123456",
      "color.fg=#111",
      "color.fg-muted=#666",
      "spacing.0.5=2px",
      "fontSize.base=1rem",
      "radius.md=6px",
    ]);
  });

  it("keeps what stylesheets declare and ignores themes of other libraries", () => {
    write("src/a.css", `:root { --primary: #000; }`);
    write("src/theme.ts", `
      import { createTheme } from "@mui/material";
      export default createTheme({ palette: { primary: { main: "#fff" }, mode: "light" } });
    `);
    write("src/other.ts", `
      import { createTheme } from "some-library";
      createTheme({ palette: { error: { main: "#f00" } } });
    `);

    expect(names()).toEqual(["color.primary=#000", "color.primary-main=#fff"]);
  });

  it("returns nothing for a project that declares no tokens", () => {
    write("styles/a.css", ".a { --local: #000; }");
    write("tailwind.config.js", "module.exports = require('./shared')");
    expect(importTokens(root)).toBeUndefined();
  });
});
