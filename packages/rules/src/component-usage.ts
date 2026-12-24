import * as ts from "typescript";
import { DesignSystem, Rule } from "@stile/types";
import { fromPackage, Import, positionOf, readImports, resolveTag, Tag, walk } from "./ast";

/** React exports that are used as tags but draw nothing */
const REACT_STRUCTURAL = ["Fragment", "StrictMode", "Suspense", "Profiler"];

function categorize(tag: Tag, designSystem: DesignSystem): "ds" | "custom" | "other" | "ignored" {
  // Context providers and consumers draw nothing
  if (/\.(Provider|Consumer)$/.test(tag.name)) return "ignored";
  const found: Import | undefined = tag.import;
  if (!found) return "custom";
  const { source } = found;
  if (designSystem.ignore.some((name) => fromPackage(source, name))) return "ignored";
  if (designSystem.packages.some((name) => fromPackage(source, name))) return "ds";
  if (source === "react" && REACT_STRUCTURAL.includes(tag.name.replace(/^React\./, ""))) return "ignored";
  return /^(\.|\/|@\/|~\/)/.test(source) ? "custom" : "other";
}

export const componentUsage: Rule = {
  name: "component-usage",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: false,
  run({ input, designSystem, fact }) {
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    walk(sourceFile, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = resolveTag(node, sourceFile, imports);
      if (!tag) return;
      fact({
        kind: "component",
        name: tag.name,
        line: positionOf(sourceFile, node).line,
        data: { category: categorize(tag, designSystem), source: tag.import?.source ?? "local" },
      });
    });
  },
};
