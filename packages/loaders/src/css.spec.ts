import { cssLoader, Stylesheet } from "./css";
import { defaultLoaders, loaders } from "./index";

const load = (content: string, path = "a.scss") =>
  (cssLoader.load({ path, absolutePath: `/project/${path}`, content }) as { kind: string; data: Stylesheet }).data.declarations;
const pairs = (content: string, path?: string) => load(content, path).map((d) => [d.property, d.value.trim()]);

describe("cssLoader", () => {
  it("is a default loader for stylesheets", () => {
    for (const file of ["a.css", "b/c.scss", "d.module.less"]) {
      expect(defaultLoaders.find((l) => l.test.test(file))?.use).toBe("css");
    }
    expect(loaders["css"]).toBe(cssLoader);
  });

  it("reads declarations from nested rules and at-rules, with offsets", () => {
    const content = "@media (max-width: 600px) {\n  a:hover, .b::after {\n    color: #fff;\n    margin : 4px }\n}";
    const found = load(content);
    expect(found.map((d) => d.property)).toEqual(["color", "margin"]);
    for (const d of found) expect(content.slice(d.offset, d.offset + d.value.length)).toBe(d.value);
  });

  it("skips comments, and keeps strings and URLs whole", () => {
    const content = [
      "/* color: red; */",
      "// margin: 4px;",
      '.a { content: "}; color: red"; background: url(http://x.test/a;b.png) /* gap: 1px */; }',
      ".b-#{$name} { @include pad(4px); @apply p-4 bg-red-500; --x: #000; $y: 1px; @z: 2px; }",
    ].join("\n");
    expect(pairs(content)).toEqual([
      ["content", '"}; color: red"'],
      ["background", "url(http://x.test/a;b.png)"],
      ["@apply", "p-4 bg-red-500"],
      ["--x", "#000"],
      ["$y", "1px"],
      ["@z", "2px"],
    ]);
  });

  it("has no line comments in plain CSS", () => {
    expect(pairs("a { b: //c; }", "a.css")).toEqual([["b", "//c"]]);
  });

  it.each(["a {", "a { } }", "/* open"])("throws ParseError for %s", (content) => {
    expect(() => load(content)).toThrow(expect.objectContaining({ name: "ParseError" }));
  });
});
