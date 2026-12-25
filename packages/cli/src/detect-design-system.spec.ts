import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createPipeline, loadConfig, scan } from "@stile/core";
import { builtins, defaults } from "./builtins";
import { detectDesignSystem } from "./detect-design-system";

describe("detectDesignSystem", () => {
  let root: string;

  const write = (file: string, content = "") => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  const manifest = (folder: string, content: object) =>
    write(path.join(folder, "package.json"), JSON.stringify(content));
  const components = (folder: string) => {
    write(`${folder}/button.tsx`, "export const Button = () => <button />;");
    write(`${folder}/card.tsx`, "export const Card = () => <div />;");
  };
  const entries = () => detectDesignSystem(root)?.entries;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-detect-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it("prefers a UI folder over a library", () => {
    manifest(".", { dependencies: { "@radix-ui/react-dialog": "1" } });
    components("components/ui");
    expect(detectDesignSystem(root)).toEqual({
      entries: ["./components/ui"],
      reason: "Found UI components in ./components/ui.",
    });
  });

  it("skips a UI folder without components", () => {
    manifest(".", { dependencies: { "@mui/material": "7", "@mui/lab": "7" } });
    write("src/ui/theme.ts");
    write("src/ui/a.test.tsx");
    write("src/ui/b.stories.tsx");
    expect(entries()).toEqual(["@mui"]);
  });

  it("names every known library in the dependencies", () => {
    manifest(".", {
      dependencies: { antd: "5", "@ant-design/icons": "5", "@radix-ui/react-tabs": "1" },
      devDependencies: { "@chakra-ui/react": "2" },
    });
    expect(entries()).toEqual(["@radix-ui", "antd"]);
  });

  it("returns undefined when unsure", () => {
    expect(detectDesignSystem(root)).toBeUndefined();
    manifest(".", { dependencies: { react: "19", "@radix-ui/react-slot": "1", "@mui/system": "7" } });
    write("src/components/nav.tsx");
    expect(detectDesignSystem(root)).toBeUndefined();
  });

  it("finds a workspace UI package, and imports of its name count", async () => {
    manifest(".", { name: "mono", workspaces: ["apps/*", "packages/*"] });
    manifest("packages/ui", { name: "@acme/ui", exports: { "./*": "./src/*.tsx" } });
    components("packages/ui/src");
    manifest("apps/web", { name: "web", dependencies: { "@acme/ui": "*" } });
    write(
      "apps/web/src/page.tsx",
      `import { Button } from "@acme/ui/button";\nexport default () => <Button />;`
    );
    expect(entries()).toEqual(["./packages/ui"]);

    write(
      "stile.config.js",
      `module.exports = {
        project: "mono",
        include: ["apps/*/src/**/*", "packages/*/src/**/*"],
        designSystem: { packages: ${JSON.stringify(entries())} },
        rules: { "component-usage": {} },
      };`
    );
    const config = loadConfig(path.join(root, "stile.config.js"), builtins, defaults);
    const report = await scan(createPipeline(config, builtins));
    expect(report.scores.adoption).toBe(1);
  });
});
