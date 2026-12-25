import * as ts from "typescript";
import { Position } from "@stile/types";

export function positionAt(sourceFile: ts.SourceFile, offset: number): Position {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(offset);
  return { line: line + 1, column: character + 1 };
}

export const positionOf = (sourceFile: ts.SourceFile, node: ts.Node) => positionAt(sourceFile, node.getStart(sourceFile));

export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  // A list, not recursion: a long "a" + "b" + ... chain nests thousands of levels deep
  const pending = [node];
  for (let next; (next = pending.pop()); ) {
    visit(next);
    const children: ts.Node[] = [];
    ts.forEachChild(next, (child) => void children.push(child));
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
  }
}

/** The package itself or one of its subpaths */
export const fromPackage = (specifier: string, name: string) => specifier === name || specifier.startsWith(`${name}/`);

export interface Import {
  source: string;
  /** The exported name; "default" or "*" for default and namespace imports */
  imported: string;
}

/** Value imports of the file, by local name */
export function readImports(sourceFile: ts.SourceFile): Map<string, Import> {
  const imports = new Map<string, Import>();
  walk(sourceFile, (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const source = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (!clause || clause.isTypeOnly) return;
      if (clause.name) imports.set(clause.name.text, { source, imported: "default" });
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) imports.set(bindings.name.text, { source, imported: "*" });
      else if (bindings) {
        for (const element of bindings.elements) {
          if (element.isTypeOnly) continue;
          imports.set(element.name.text, { source, imported: (element.propertyName ?? element.name).text });
        }
      }
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      const source = requiredSource(node.initializer);
      if (source === undefined) return;
      if (ts.isIdentifier(node.name)) imports.set(node.name.text, { source, imported: "*" });
      else if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          if (!ts.isIdentifier(element.name)) continue;
          const imported = element.propertyName && ts.isIdentifier(element.propertyName) ? element.propertyName.text : element.name.text;
          imports.set(element.name.text, { source, imported });
        }
      }
    }
  });
  return imports;
}

/** The module named by require("x") */
function requiredSource(node: ts.Expression): string | undefined {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== "require") return undefined;
  const [argument] = node.arguments;
  return argument && ts.isStringLiteralLike(argument) ? argument.text : undefined;
}

export interface Tag {
  /** As resolved: aliases and namespaces removed, for example "Button" or "Card.Header" */
  name: string;
  /** As written in the file */
  written: string;
  import?: Import;
}

/** Null for DOM elements */
export function resolveTag(
  element: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  sourceFile: ts.SourceFile,
  imports: Map<string, Import>
): Tag | null {
  const tag = element.tagName;
  if (ts.isJsxNamespacedName(tag)) return null;
  const written = tag.getText(sourceFile).replace(/\s+/g, "");
  const [base, ...members] = written.split(".");
  const found = imports.get(base);
  if (!found) {
    if (!members.length && /^[a-z]/.test(base)) return null;
    return { name: written, written };
  }
  let path = [base, ...members];
  if (members.length && found.imported === "*") path = members;
  else if (found.imported !== "*" && found.imported !== "default") path = [found.imported, ...members];
  return { name: path.join("."), written, import: found };
}
