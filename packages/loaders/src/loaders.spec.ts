import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as ts from "typescript";
import { defaultLoaders, loaders, manifestLoader, tsLoader } from "./index";

const source = (file: string, content: string, absolutePath = `/project/${file}`) => ({ path: file, absolutePath, content });

const errorName = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    return (error as Error).name;
  }
  return "none";
};

describe("tsLoader", () => {
  it.each(["a.js", "a.jsx", "a.tsx", "a.mjs", "a.cjs"])("parses %s", (file) => {
    const code = /x$|js$/.test(file) ? "const a = <div />;" : "const a = 1;";
    const result = tsLoader.load(source(file, code)) as { kind: string; data: ts.SourceFile };
    expect(result.kind).toBe("ts-ast");
    expect(result.data.statements).toHaveLength(1);
  });

  it("parses TypeScript only syntax in ts files", () => {
    expect(errorName(() => tsLoader.load(source("a.ts", "const a = <number>b; interface A {}")))).toBe("none");
  });

  it.each([
    ["a.ts", "const = ;"],
    ["a.tsx", "const a = <div>;"],
    ["a.js", "function ("],
  ])("throws ParseError for %s", (file, code) => {
    expect(errorName(() => tsLoader.load(source(file, code)))).toBe("ParseError");
  });
});

describe("manifestLoader", () => {
  let root: string;
  const write = (file: string, data: unknown) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(data));
  };
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stile-manifest-"));
    write("node_modules/react/package.json", { version: "18.2.0" });
    write("node_modules/@acme/ui/package.json", { version: "1.0.0" });
    write("apps/web/node_modules/@acme/ui/package.json", { version: "2.0.0" });
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it("reports declared and installed versions, looking upward", () => {
    const content = JSON.stringify({
      name: "web",
      dependencies: { react: "^18.0.0", "@acme/ui": "*" },
      devDependencies: { "stile-missing-package": "1" },
    });
    const result = manifestLoader.load(source("apps/web/package.json", content, path.join(root, "apps/web/package.json")));
    expect(result).toEqual({
      kind: "manifest",
      data: {
        dependencies: [
          { name: "react", field: "dependencies", declared: "^18.0.0", installed: "18.2.0" },
          { name: "@acme/ui", field: "dependencies", declared: "*", installed: "2.0.0" },
          { name: "stile-missing-package", field: "devDependencies", declared: "1" },
        ],
      },
    });
  });

  it.each(["{ nope", "[]", "null"])("throws ParseError for %s", (content) => {
    expect(errorName(() => manifestLoader.load(source("package.json", content)))).toBe("ParseError");
  });
});

describe("defaultLoaders", () => {
  const match = (file: string) => defaultLoaders.find((entry) => entry.test.test(file))?.use;

  it("matches sources and manifests", () => {
    for (const file of ["a.js", "a.jsx", "src/a.ts", "a.tsx", "a.mjs", "a.cts"]) expect(match(file)).toBe("ts");
    expect(match("package.json")).toBe("manifest");
    expect(match("apps/web/package.json")).toBe("manifest");
    for (const use of defaultLoaders.map((l) => l.use)) expect(loaders[use]?.name).toBe(use);
  });

  it("leaves other files alone", () => {
    for (const file of ["a.css", "my-package.json", "tsconfig.json", "a.vue"]) expect(match(file)).toBeUndefined();
  });
});
