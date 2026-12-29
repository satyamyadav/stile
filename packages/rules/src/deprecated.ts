import * as ts from "typescript";
import { Rule } from "@stile/types";
import { positionOf, readImports, resolveTag, Tag, walk } from "./ast";
import { calls, categorizer, exportedName } from "./categorize";
import { isComponentName, isObject, isText } from "./options";
import { readProp, UNREADABLE } from "./read-prop";
import { isInside } from "./resolve";

/** Component name, "Component[prop]" or "Component[prop=value]", to what to use instead */
export type DeprecatedOptions = Record<string, string>;

interface PropEntry {
  key: string;
  component: string;
  prop: string;
  value?: string;
}

const PROP_NAME = /^[A-Za-z_$][\w$-]*(:[A-Za-z_$][\w$-]*)?$/;

/** A key with brackets; a text says what is wrong with it */
function propEntry(key: string): PropEntry | string {
  const wrong = (why: string) => `deprecated: "${key}" ${why}. Write "Button[variant]" or "Button[variant=link]"`;
  const match = /^([^[\]]*)\[([^\]=]*)(=[^\]]*)?\]$/.exec(key.trim());
  if (!match) return wrong("needs one [ and a ] at its end");
  const [, component, prop, written] = match;
  const value = written?.slice(1);
  if (!prop) return wrong("names no prop");
  if (value === "") return wrong("has an empty value");
  if (prop === "children") return wrong("names children, which are written between tags and can't be read as a prop");
  if ([key, component, prop, value ?? ""].some((part) => part !== part.trim())) {
    return wrong("has a space around the key, a bracket or =");
  }
  if (!isComponentName(component)) return wrong("does not start with a component name");
  if (!PROP_NAME.test(prop)) return wrong("does not name a prop as JSX writes it");
  // The values the code writes are compared without quotes or braces
  if (value && /^["'`{]|["'`}]$/.test(value)) return wrong("has quotes or braces around its value");
  if (value === "null" || value === "undefined") return wrong("lists a value that leaves the prop unset, so nothing would match");
  return { key, component, prop, ...(value !== undefined && { value }) };
}

const isPropKey = (key: string) => /[[\]]/.test(key);

/** Names that import statements bind, without require() */
const importedNames = (sourceFile: ts.SourceFile) =>
  new Set(
    sourceFile.statements.flatMap((statement) => {
      const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined;
      if (!clause || clause.isTypeOnly) return [];
      const bindings = clause.namedBindings;
      const named = !bindings ? [] : ts.isNamespaceImport(bindings) ? [bindings] : [...bindings.elements];
      return [clause, ...named].flatMap(({ name }) => (name ? [name.text] : []));
    })
  );

/** ["UI", "Button"] for UI.Button */
function chain(node: ts.Node): string[] | undefined {
  if (ts.isIdentifier(node)) return [node.text];
  if (!ts.isPropertyAccessExpression(node)) return undefined;
  const owner = chain(node.expression);
  return owner && [...owner, node.name.text];
}

/** Whether a name is used as a value, as in as={Button}; not declared, a type, a tag or the owner of a member */
function isPassed(node: ts.Node): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent) || ts.isImportSpecifier(parent)) return false;
  // Tags of a re-export are read where they are
  if (ts.isExportSpecifier(parent) || ts.isExportAssignment(parent)) return false;
  if ((ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent) || ts.isJsxClosingElement(parent)) && parent.tagName === node) return false;
  // { Button } names what it passes
  if (!ts.isShorthandPropertyAssignment(parent) && (parent as ts.NamedDeclaration).name === node) return false;
  if (ts.isBindingElement(parent) && parent.propertyName === node) return false;
  // Tags of a styled(), memo() or observer() wrapper are read as tags of what it wraps
  if (ts.isCallExpression(parent) && parent.arguments[0] === node && calls(parent, ["styled", "memo", "observer"])) return false;
  for (let outer: ts.Node = parent; !ts.isSourceFile(outer); outer = outer.parent) {
    if (ts.isTypeNode(outer)) return false;
  }
  return true;
}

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
      if (isPropKey(name)) {
        const entry = propEntry(name);
        if (typeof entry === "string") return [entry];
      } else if (!isComponentName(name)) {
        return [`deprecated: "${name}" is not a component name such as "Button" or "Menu.Item"`];
      }
      return isText(text) ? [] : [`deprecated.${name} must be text that says what to use instead`];
    });
  },
  run({ file, input, report, designSystem }, options) {
    if (isInside(file.absolutePath, designSystem)) return;
    const sourceFile = input.data as ts.SourceFile;
    const imports = readImports(sourceFile);
    const categorize = categorizer(designSystem, file.absolutePath, sourceFile, imports);
    const props = new Map<string, PropEntry[]>();
    for (const key of Object.keys(options).filter(isPropKey)) {
      const entry = propEntry(key);
      if (typeof entry !== "string") props.set(entry.component, [...(props.get(entry.component) ?? []), entry]);
    }
    /** What a tag is a use of: its exact name, and the listed name if the component as a whole is */
    const useOf = (tag: Tag) => {
      const { component, setsProps } = categorize(tag);
      if (component === undefined) return {};
      const name = exportedName(component, tag);
      const parts = name.split(".");
      // The most specific entry wins: "Menu.Legacy" over "Menu"
      for (; parts.length; parts.pop()) {
        const whole = parts.join(".");
        if (whole !== "severity" && Object.prototype.hasOwnProperty.call(options, whole)) return { name, whole };
      }
      return { name, setsProps };
    };
    const used: string[] = [];
    const found = (name: string, node: ts.Node) => {
      used.push(name);
      report({ message: `${name} is deprecated: ${options[name]}`, ...positionOf(sourceFile, node), data: { component: name } });
    };

    // Messages and data hold names and values from the config only, never text read from the code
    const propUsed = ({ key, component, prop, value }: PropEntry, node: ts.Node) =>
      report({
        message: `${key} is deprecated: ${options[key]}`,
        ...positionOf(sourceFile, node),
        data: { component, prop, ...(value !== undefined && { value }) },
      });
    const propUnclear = ({ key, component, prop, value }: PropEntry, node: ts.Node) =>
      report({
        unclear: true,
        message: `${key} may be used here: "${prop}" can't be read`,
        ...positionOf(sourceFile, node),
        data: { component, prop, ...(value !== undefined && { value }) },
      });

    const checkProps = (element: ts.JsxOpeningElement | ts.JsxSelfClosingElement, entries: PropEntry[], setsProps?: boolean) => {
      const reads = entries.map((entry) => {
        const { values, written } = readProp(element, entry.prop, setsProps);
        const certain = entry.value === undefined ? written : values.get(entry.value);
        return { entry, certain, unclear: values.get(UNREADABLE) };
      });
      for (const { entry, certain, unclear } of reads) {
        if (certain) {
          // "Button[kind=a]" says more than "Button[kind]"
          const narrower = entry.value === undefined &&
            reads.some((other) => other.certain && other.entry.prop === entry.prop && other.entry.value !== undefined);
          if (!narrower) propUsed(entry, certain);
        } else if (unclear) propUnclear(entry, unclear);
      }
    };

    walk(sourceFile, (node) => {
      if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
      const tag = resolveTag(node, sourceFile, imports);
      if (!tag) return;
      const { name, whole, setsProps } = useOf(tag);
      if (whole) return found(whole, node);
      const entries = name === undefined ? undefined : props.get(name);
      if (!entries) return;
      checkProps(node, entries, setsProps);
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
        const { whole } = useOf({ name: local, written: local, import: { source, imported } });
        // A tag of the component or of one of its members already stands for this file
        if (whole && !used.some((other) => other === whole || other.startsWith(`${whole}.`))) found(whole, node);
      }
    }

    // A component passed on, as for as={Button}, is given props where the code does not show them
    if (!props.size) return;
    const locals = importedNames(sourceFile);
    const passed = new Set<string>();
    walk(sourceFile, (node) => {
      const written = chain(node);
      const [local, ...members] = written ?? [];
      const found = locals.has(local) ? imports.get(local) : undefined;
      if (!written || !found || !isPassed(node)) return;
      // As resolveTag names it: without the namespace or the local name of a named import
      const path = found.imported === "*" ? members : found.imported === "default" ? written : [found.imported, ...members];
      const { name, whole } = useOf({ name: path.join("."), written: written.join("."), import: found });
      const entries = name === undefined || whole ? undefined : props.get(name);
      if (!entries || passed.has(name as string)) return;
      passed.add(name as string);
      for (const entry of entries) propUnclear(entry, node);
    });
  },
};
