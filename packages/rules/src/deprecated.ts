import * as ts from "typescript";
import { Rule } from "@stile/types";
import { positionOf, readImports, resolveTag, Tag, walk } from "./ast";
import { categorizer, exportedName } from "./categorize";
import { isComponentName, isObject, isText } from "./options";
import { isInside } from "./resolve";

/** Component name to what to use instead */
export type DeprecatedOptions = Record<string, string>;

export const deprecated: Rule<DeprecatedOptions> = {
  name: "deprecated",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  validate(options) {
    if (!isObject(options)) return ["deprecated options must be an object of component names and what to use instead"];
    // "severity" is the setting every rule has
    const listed = Object.entries(options).filter(([name]) => name !== "severity");
    if (!listed.length) {
      return ["deprecated names no components. Your own options replace a preset's, so repeat or spread its list; set the rule to false to turn it off"];
    }
    return listed.flatMap(([name, text]) => {
      if (!isComponentName(name)) return [`deprecated: "${name}" is not a component name such as "Button" or "Menu.Item"`];
      return isText(text) ? [] : [`deprecated.${name} must be text that says what to use instead`];
    });
  },
  run({ file, input, report, designSystem }, options) {
    if (isInside(file.absolutePath, designSystem)) return;
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    const categorize = categorizer(designSystem, file.absolutePath, sourceFile, imports);
    /** The listed name a tag is a use of */
    const listed = (tag: Tag): string | undefined => {
      const { component } = categorize(tag);
      if (component === undefined) return undefined;
      const parts = exportedName(component, tag).split(".");
      // The most specific entry wins: "Menu.Legacy" over "Menu"
      for (; parts.length; parts.pop()) {
        const name = parts.join(".");
        if (name !== "severity" && Object.prototype.hasOwnProperty.call(options, name)) return name;
      }
      return undefined;
    };
    const used: string[] = [];
    const found = (name: string, node: ts.Node) => {
      used.push(name);
      report({ message: `${name} is deprecated: ${options[name]}`, ...positionOf(sourceFile, node), data: { component: name } });
    };

    walk(sourceFile, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = resolveTag(node, sourceFile, imports);
      const name = tag && listed(tag);
      if (name) found(name, node);
    });

    // An import with no such tag, as for as={OldButton} or createElement(OldButton), breaks too when it is removed
    for (const statement of sourceFile.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const source = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly) continue;
      const bindings: Array<[node: ts.Node, local: string, imported: string]> = [];
      if (clause.name) bindings.push([clause.name, clause.name.text, "default"]);
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const element of clause.namedBindings.elements) {
          if (!element.isTypeOnly) bindings.push([element, element.name.text, (element.propertyName ?? element.name).text]);
        }
      }
      for (const [node, local, imported] of bindings) {
        const name = listed({ name: local, written: local, import: { source, imported } });
        // A tag of the component or of one of its members already stands for this file
        if (name && !used.some((other) => other === name || other.startsWith(`${name}.`))) found(name, node);
      }
    }
  },
};
