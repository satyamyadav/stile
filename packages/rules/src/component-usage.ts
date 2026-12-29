import * as ts from "typescript";
import { BUILT_ON_SYSTEM, Rule } from "@stile/types";
import { positionOf, readImports, resolveTag, walk } from "./ast";
import { categorizer, exportedName } from "./categorize";
import { isInside } from "./resolve";

export const componentUsage: Rule = {
  name: "component-usage",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: false,
  run({ file, input, designSystem, fact }) {
    // What the design system uses to build itself says nothing about adoption
    if (isInside(file.absolutePath, designSystem)) return;
    const configured = designSystem.packages.length + (designSystem.paths?.length ?? 0);
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    const categorize = categorizer(designSystem, file.absolutePath, sourceFile, imports);
    walk(sourceFile, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = resolveTag(node, sourceFile, imports);
      if (!tag) return;
      const { category, system, component, built } = categorize(tag);
      fact({
        kind: "component",
        // A wrapper or another name counts as the design system component it draws
        name: category === "ds" && component ? exportedName(component, tag) : tag.name,
        line: positionOf(sourceFile, node).line,
        // Not a category or data: those would change shares and split trends
        ...(built && { value: BUILT_ON_SYSTEM }),
        data: {
          category,
          source: tag.import?.source ?? "local",
          ...(system !== undefined && { system }),
          // Reporters only see facts, so this is how they know to break adoption down
          ...(system !== undefined && configured > 1 && { systems: String(configured) }),
        },
      });
    });
  },
};
