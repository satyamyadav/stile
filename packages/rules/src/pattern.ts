import * as ts from "typescript";
import { Rule, Severity } from "@stile/types";
import { fromPackage, positionAt, positionOf, readImports, resolveTag, walk } from "./ast";
import { entryProblems, isObject, isText } from "./options";
import { isInside } from "./resolve";

export interface Pattern {
  id: string;
  severity?: Severity;
  message?: string;
  /** Banned package, with its subpaths */
  import?: string;
  /** "Component.prop", or "prop" on any element */
  prop?: string;
  /** Banned text, matched as written */
  text?: string;
  /** Banned plain HTML tag, such as "button"; the design system's own files may use it */
  element?: string;
}

const KINDS = ["import", "prop", "text", "element"] as const;

/** The module a node imports, re-exports or requires */
function moduleOf(node: ts.Node): ts.StringLiteralLike | undefined {
  let specifier: ts.Node | undefined;
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
  else if (ts.isExternalModuleReference(node)) specifier = node.expression;
  else if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  ) specifier = node.arguments[0];
  return specifier && ts.isStringLiteralLike(specifier) ? specifier : undefined;
}

export const pattern: Rule<Pattern[]> = {
  name: "pattern",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  validate(options) {
    if (isObject(options) && !Object.keys(options).length) return [];
    if (!Array.isArray(options)) return ["pattern options must be a list"];
    return options.flatMap((entry: unknown, index) => {
      const problems = entryProblems(entry, index, "pattern", [...KINDS]);
      if (!isObject(entry)) return problems;
      const given = KINDS.filter((kind) => entry[kind] !== undefined);
      if (!given.length) problems.push(`pattern[${index}] needs "import", "prop", "text" or "element"`);
      for (const kind of given) {
        if (!isText(entry[kind])) problems.push(`pattern[${index}].${kind} must be text`);
        else if (kind === "element" && !/^[a-z][a-z0-9-]*$/.test(entry[kind])) {
          problems.push(`pattern[${index}].element must be a plain tag such as "button"; to ban a component use "import"`);
        }
      }
      return problems;
    });
  },
  run({ file, input, report, designSystem }, options) {
    const patterns = Array.isArray(options) ? options : [];
    if (!patterns.length) return;
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    const own = isInside(file.absolutePath, designSystem);
    const found = (entry: Pattern, message: string, at: { line: number; column: number }) =>
      report({ message: entry.message ?? message, severity: entry.severity, ...at, data: { id: entry.id } });

    walk(sourceFile, (node) => {
      const specifier = moduleOf(node);
      if (specifier) {
        for (const entry of patterns) {
          if (entry.import && fromPackage(specifier.text, entry.import)) {
            found(entry, `Import of "${specifier.text}" is not allowed`, positionOf(sourceFile, specifier));
          }
        }
      }
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      if (!own) {
        const written = node.tagName.getText(sourceFile);
        for (const entry of patterns) {
          if (entry.element !== written) continue;
          found(entry, `Element "<${written}>" is not allowed`, positionOf(sourceFile, node.tagName));
        }
      }
      const tag = resolveTag(node, sourceFile, imports);
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute)) continue;
        const prop = attribute.name.getText(sourceFile);
        for (const entry of patterns) {
          if (!entry.prop) continue;
          const dot = entry.prop.lastIndexOf(".");
          const component = entry.prop.slice(0, Math.max(dot, 0));
          if (entry.prop.slice(dot + 1) !== prop) continue;
          if (component && tag?.name !== component && tag?.written !== component) continue;
          found(entry, `Prop "${entry.prop}" is not allowed`, positionOf(sourceFile, attribute));
        }
      }
    });

    for (const entry of patterns) {
      if (!entry.text) continue;
      for (let i = file.content.indexOf(entry.text); i !== -1; i = file.content.indexOf(entry.text, i + entry.text.length)) {
        found(entry, `Text "${entry.text}" is not allowed`, positionAt(sourceFile, i));
      }
    }
  },
};
