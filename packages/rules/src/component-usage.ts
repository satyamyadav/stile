import * as ts from "typescript";
import { Rule } from "@stile/types";
import { positionOf, readImports, resolveTag, walk } from "./ast";
import { categorizer } from "./categorize";
import { isInside } from "./resolve";

export const componentUsage: Rule = {
  name: "component-usage",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: false,
  run({ file, input, designSystem, fact }) {
    // What the design system uses to build itself says nothing about adoption
    if (isInside(file.absolutePath, designSystem)) return;
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    const categorize = categorizer(designSystem, file.absolutePath, sourceFile, imports);
    walk(sourceFile, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = resolveTag(node, sourceFile, imports);
      if (!tag) return;
      fact({
        kind: "component",
        name: tag.name,
        line: positionOf(sourceFile, node).line,
        data: { category: categorize(tag), source: tag.import?.source ?? "local" },
      });
    });
  },
};
