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
        designSystem: { packages: [], ignore: [], tokens: tokens() },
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

  it("returns nothing for a project that declares no tokens", () => {
    write("styles/a.css", ".a { --local: #000; }");
    write("tailwind.config.js", "module.exports = require('./shared')");
    expect(importTokens(root)).toBeUndefined();
  });
});
