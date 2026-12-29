/** Where a component comes from, following local barrels and styled(), memo() and observer() wrappers */
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";
import { DesignSystem } from "@stile/types";
import { fromPackage, Import, readImports, resolveTag, Tag, walk } from "./ast";
import { isInside, isLocalImport, resolveImport } from "./resolve";

export type Category = "ds" | "custom" | "other" | "ignored";

export interface Origin {
  category: Category;
  /** For "ds", the designSystem.packages entry: the package name, or the path from the root */
  system?: string;
  /** For "ds", the name the design system exports, with members, such as "Menu.Item" */
  component?: string;
  /** Reached through styled(X).attrs(), which gives X props that the tag does not show */
  setsProps?: boolean;
  /** For "custom", the code of the component, where it can be found */
  definition?: { module: Module; node: ts.Node };
}

const CUSTOM: Origin = { category: "custom" };
const OTHER: Origin = { category: "other" };
const IGNORED: Origin = { category: "ignored" };

/** React exports that are used as tags but draw nothing */
const REACT_STRUCTURAL = ["Fragment", "StrictMode", "Suspense", "Profiler"];
/** Stops circular re-exports and wrappers */
const MAX_DEPTH = 10;
/** HTML tags that a design system has components for; other tags are layout and text */
const CONTROLS = ["button", "input", "select", "textarea", "table", "dialog", "label"];
/** Percent of the parts of a component built on the design system that may be custom */
const MAX_CUSTOM = 30;

/**
 * The component a default import of a file or subpath names: its last part, or the folder of an index;
 * "default" for the root, where only the local name says
 */
function defaultName(segments: string[]): string {
  const parts = segments.map((part) => part.replace(/\.[mc]?[jt]sx?$/, ""));
  if (parts[parts.length - 1] === "index") parts.pop();
  const last = parts.pop();
  if (!last || last === "src") return "default";
  // old-button.tsx, old_button.tsx and oldButton.tsx all hold OldButton
  return last.replace(/(^|[-_]+)([a-z0-9])/gi, (_, __, letter) => letter.toUpperCase());
}

interface Module {
  file: string;
  sourceFile: ts.SourceFile;
  imports: Map<string, Import>;
  variables?: Map<string, Variable>;
}

interface Variable {
  value: ts.Expression;
  /** The property taken from the value by destructuring */
  property?: string;
}

/** Parsed re-export files, kept for one configuration, so for one scan */
const caches = new WeakMap<DesignSystem, Map<string, Module | null>>();

function variablesOf(module: Module): Map<string, Variable> {
  if (!module.variables) {
    const variables = new Map<string, Variable>();
    walk(module.sourceFile, (node) => {
      if (!ts.isVariableDeclaration(node) || !node.initializer) return;
      const value = unmemo(node.initializer);
      if (ts.isIdentifier(node.name)) variables.set(node.name.text, { value });
      else if (ts.isObjectBindingPattern(node.name)) {
        for (const { name, propertyName, dotDotDotToken } of node.name.elements) {
          const property = propertyName ?? name;
          if (dotDotDotToken || !ts.isIdentifier(name) || !ts.isIdentifier(property)) continue;
          variables.set(name.text, { value, property: property.text });
        }
      }
    });
    // A top level function or class is not replaced by a variable of an inner scope
    for (const statement of module.sourceFile.statements) {
      if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
        variables.delete(statement.name.text);
      }
    }
    module.variables = variables;
  }
  return module.variables;
}

/** ["Form", "Item"] for Form.Item; undefined for anything that is not a name or a property of one */
function namesOf(node: ts.Expression): string[] | undefined {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) {
    const owner = namesOf(node.expression);
    return owner && [...owner, node.name.text];
  }
  if (
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node)
  ) {
    return namesOf(node.expression);
  }
  return undefined;
}

const declares = (name: ts.BindingName, wanted: string): boolean =>
  ts.isIdentifier(name)
    ? name.text === wanted
    : ts.isObjectBindingPattern(name) && name.elements.some((element) => declares(element.name, wanted));

/** Whether a node calls one of these functions, as memo() or as React.memo() */
export function calls(node: ts.Expression, names: string[]): node is ts.CallExpression {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
  return ts.isIdentifier(name) && names.includes(name.text);
}

/** X in memo(X) and observer(X), which draw what X draws; any other expression as it is */
function unmemo(node: ts.Expression): ts.Expression {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return unmemo(node.expression);
  return calls(node, ["memo", "observer"]) && node.arguments.length ? unmemo(node.arguments[0]) : node;
}

/** X in styled(X)(...), styled(X)`...` and styled(X).attrs(...)`...` */
function styledTarget(node: ts.Expression): ts.Expression | undefined {
  if (ts.isCallExpression(node)) {
    if (!ts.isIdentifier(node.expression) || node.expression.text !== "styled") return styledTarget(node.expression);
    const [target] = node.arguments;
    return target && (ts.isIdentifier(target) || ts.isPropertyAccessExpression(target)) ? target : undefined;
  }
  if (ts.isTaggedTemplateExpression(node)) return styledTarget(node.tag);
  if (
    ts.isPropertyAccessExpression(node) || ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) || ts.isNonNullExpression(node)
  ) {
    return styledTarget(node.expression);
  }
  return undefined;
}

const isNamed = (node: ts.Statement, name: string) =>
  (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name?.text === name;

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((modifier) => modifier.kind === kind);

/** styled(X).attrs(...) gives X props that its use does not show */
const styledOrigin = (node: ts.Expression, origin: Origin): Origin =>
  /\.attrs\b/.test(node.getText()) ? { ...origin, setsProps: true } : origin;

/** A custom component and its code; a property of one, such as Tabs.List, has code of its own that is not looked for */
const customAt = (module: Module, node: ts.Node | undefined, members: string[]): Origin =>
  node && !members.length ? { category: "custom", definition: { module, node } } : CUSTOM;

const lookups = new WeakMap<DesignSystem, Map<string, Origin>>();
/** Whether a component is built on the design system, by its code */
const built = new WeakMap<ts.Node, boolean>();

/** The name the design system exports; a default import of the package root goes by its local name */
export const exportedName = (component: string, tag: Tag) =>
  component.replace(/^default(?=\.|$)/, tag.written.split(".")[0]);

export function categorizer(
  designSystem: DesignSystem,
  file: string,
  sourceFile: ts.SourceFile,
  imports: Map<string, Import>
): (tag: Tag) => Origin & { built: boolean } {
  const cache = caches.get(designSystem) ?? new Map<string, Module | null>();
  caches.set(designSystem, cache);

  function load(target: string): Module | null {
    let module = cache.get(target);
    if (module === undefined) {
      try {
        const parsed = ts.createSourceFile(target, fs.readFileSync(target, "utf-8"), ts.ScriptTarget.Latest, true);
        module = { file: target, sourceFile: parsed, imports: readImports(parsed) };
      } catch {
        module = null;
      }
      cache.set(target, module);
    }
    return module;
  }

  const isListed = (source: string, names: string[]) => names.some((name) => fromPackage(source, name));

  /** The most specific listed package a specifier comes from */
  const listedPackage = (source: string) =>
    designSystem.packages.filter((name) => fromPackage(source, name)).sort((a, b) => b.length - a.length)[0];

  const fromSystem = (system: string, names: string[]): Origin => ({ category: "ds", system, component: names.join(".") });

  /** A file in a design system path, named after the most specific path that holds it */
  function fromPath(target: string, names: string[]): Origin {
    const [root] = (designSystem.paths ?? [])
      .filter((entry) => target === entry || target.startsWith(entry + path.sep))
      .sort((a, b) => b.length - a.length);
    if (designSystem.root === undefined) return fromSystem(root, names);
    const relative = path.relative(designSystem.root, root).split(path.sep).join("/");
    return fromSystem(!relative ? "." : relative.startsWith("../") ? relative : `./${relative}`, names);
  }

  /** A name imported from "source"; "members" are what follows it in the tag */
  function imported(from: string, found: Import, members: string[], depth: number): Origin {
    const { source } = found;
    if (isListed(source, designSystem.ignore)) return IGNORED;
    const namespace = found.imported === "*";
    /** The name at the design system's edge; "segments" lead to the file that a default import names */
    const names = (segments: () => string[]) =>
      namespace ? members : [found.imported === "default" ? defaultName(segments()) : found.imported, ...members];
    const listed = listedPackage(source);
    if (listed !== undefined) return fromSystem(listed, names(() => source.slice(listed.length).split("/").filter(Boolean)));
    const name = namespace ? members[0] : found.imported;
    // React.Fragment through the default import names the member, not "default"
    if (source === "react" && REACT_STRUCTURAL.includes(found.imported === "default" ? members[0] : name)) return IGNORED;
    const target = resolveImport(from, source, designSystem);
    if (target === undefined) {
      return /^(\.|\/|@\/|~\/)/.test(source) || isLocalImport(source, designSystem) ? CUSTOM : OTHER;
    }
    if (isInside(target, designSystem)) {
      const segments = () => {
        const root = (designSystem.paths ?? []).find((entry) => target.startsWith(entry + path.sep));
        return root === undefined ? [path.basename(target)] : path.relative(root, target).split(path.sep);
      };
      return fromPath(target, names(segments));
    }
    const rest = namespace ? members.slice(1) : members;
    const look = () => {
      const module = depth < MAX_DEPTH && name !== undefined ? load(target) : null;
      return (module && exported(module, name, rest, depth + 1)) || CUSTOM;
    };
    // Only a lookup that started at depth 0 had the whole depth to search with, so only it is kept
    if (depth > 0) return look();
    let known = lookups.get(designSystem);
    if (!known) lookups.set(designSystem, (known = new Map()));
    const key = JSON.stringify([target, name, rest]);
    let origin = known.get(key);
    if (!origin) known.set(key, (origin = look()));
    return origin;
  }

  /** A name declared or imported in a module */
  function local(module: Module, name: string, members: string[], depth: number): Origin {
    const found = module.imports.get(name);
    if (found) return imported(module.file, found, members, depth);
    const variable = variablesOf(module).get(name);
    if (!variable) return customAt(module, module.sourceFile.statements.find((s) => isNamed(s, name)), members);
    if (depth >= MAX_DEPTH) return CUSTOM;
    const { value, property } = variable;
    if (property === undefined) {
      if (calls(value, ["createContext"])) return IGNORED;
      const target = styledTarget(value);
      if (target) return styledOrigin(value, expression(module, target, [], depth + 1) ?? CUSTOM);
    }
    // Another name for a component, such as Form.Item or { Title } of Typography
    const taken = property === undefined ? members : [property, ...members];
    return expression(module, value, taken, depth + 1) ?? customAt(module, value, taken);
  }

  /** A name or property chain; undefined for other expressions */
  function expression(module: Module, node: ts.Expression, members: string[], depth: number): Origin | undefined {
    const names = namesOf(node);
    if (!names) return undefined;
    const [base, ...rest] = names;
    return local(module, base, [...rest, ...members], depth);
  }

  /** What a module exports under a name; undefined if it does not */
  function exported(
    module: Module, name: string, members: string[], depth: number,
    // Barrels that export each other would otherwise be walked once for every route through them
    visited = new Set<string>()
  ): Origin | undefined {
    visited.add(module.file);
    const stars: string[] = [];
    for (const statement of module.sourceFile.statements) {
      if (ts.isExportDeclaration(statement)) {
        const from = statement.moduleSpecifier;
        const source = from && ts.isStringLiteral(from) ? from.text : undefined;
        const clause = statement.exportClause;
        if (!clause) {
          if (source !== undefined) stars.push(source);
        } else if (ts.isNamespaceExport(clause)) {
          if (source !== undefined && clause.name.text === name) {
            return imported(module.file, { source, imported: "*" }, members, depth);
          }
        } else {
          const element = clause.elements.find((e) => e.name.text === name);
          if (!element) continue;
          const original = (element.propertyName ?? element.name).text;
          return source === undefined
            ? local(module, original, members, depth)
            : imported(module.file, { source, imported: original }, members, depth);
        }
      } else if (ts.isExportAssignment(statement) && name === "default") {
        const value = unmemo(statement.expression);
        const alias = expression(module, value, members, depth);
        if (alias) return alias;
        const target = styledTarget(value);
        const origin = target && expression(module, target, [], depth);
        return origin ? styledOrigin(value, origin) : customAt(module, value, members);
      } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
        if (ts.isVariableStatement(statement)) {
          const declared = statement.declarationList.declarations.some((d) => declares(d.name, name));
          if (declared) return local(module, name, members, depth);
        } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
          if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? name === "default" : statement.name?.text === name) {
            return customAt(module, statement, members);
          }
        }
      }
    }
    if (depth >= MAX_DEPTH || name === "default") return undefined;

    for (const source of stars) {
      const target = resolveImport(module.file, source, designSystem);
      if (target === undefined) continue;
      const next = load(target);
      const origin = next && !visited.has(next.file) && exported(next, name, members, depth + 1, visited);
      if (origin) return isInside(target, designSystem) ? fromPath(target, [name, ...members]) : origin;
    }
    // "export * from" a design system package cannot be looked into
    // With several such packages in one barrel, the first is assumed
    const listed = stars.map(listedPackage).find((entry) => entry !== undefined);
    return listed === undefined ? undefined : fromSystem(listed, [name, ...members]);
  }

  function originOf(module: Module, tag: Tag): Origin {
    const [base, ...members] = tag.written.split(".");
    const origin = () => (tag.import ? imported(module.file, tag.import, members, 0) : local(module, base, members, 0));
    if (!/\.(Provider|Consumer)$/.test(tag.name) && !/Context$/.test(tag.name)) return origin();
    // Context providers, consumers and contexts draw nothing, but one of the design system is still a use of it
    const { component } = origin();
    return component === undefined ? IGNORED : { category: "ignored", component };
  }

  /** Uses the design system, and at most MAX_CUSTOM percent of its components and controls are custom */
  function isBuilt({ definition }: Origin): boolean {
    if (!definition) return false;
    const { module, node } = definition;
    const known = built.get(node);
    if (known !== undefined) return known;
    // shortcut: components that draw each other see the first of them as custom, so the answer can depend on
    // which is asked first; settle such groups together if it shows up in real projects
    built.set(node, false);
    let system = 0;
    let custom = 0;
    walk(node, (child) => {
      if (!ts.isJsxOpeningElement(child) && !ts.isJsxSelfClosingElement(child)) return;
      const tag = resolveTag(child, module.sourceFile, module.imports);
      if (!tag) {
        if (CONTROLS.includes(child.tagName.getText(module.sourceFile))) custom++;
        return;
      }
      const origin = originOf(module, tag);
      if (origin.category === "ds" || isBuilt(origin)) system++;
      else if (origin.category === "custom") custom++;
    });
    const result = system > 0 && custom * 100 <= (system + custom) * MAX_CUSTOM;
    built.set(node, result);
    return result;
  }

  const current: Module = { file, sourceFile, imports };
  return (tag) => {
    const origin = originOf(current, tag);
    // Worked out only when read: it walks the component's code, and the order of those walks can change its answer
    return {
      ...origin,
      get built() {
        return isBuilt(origin);
      },
    };
  };
}
