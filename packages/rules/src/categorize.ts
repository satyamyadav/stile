/** Where a component comes from, following local barrels and styled() wrappers */
import * as fs from "fs";
import * as ts from "typescript";
import { DesignSystem } from "@stile/types";
import { fromPackage, Import, readImports, Tag, walk } from "./ast";
import { isInside, isLocalImport, resolveImport } from "./resolve";

export type Category = "ds" | "custom" | "other" | "ignored";

/** React exports that are used as tags but draw nothing */
const REACT_STRUCTURAL = ["Fragment", "StrictMode", "Suspense", "Profiler"];
/** Stops circular re-exports and wrappers */
const MAX_DEPTH = 10;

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
      const value = node.initializer;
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

function isCreateContext(node: ts.Expression): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
  return ts.isIdentifier(name) && name.text === "createContext";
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

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((modifier) => modifier.kind === kind);

export function categorizer(
  designSystem: DesignSystem,
  file: string,
  sourceFile: ts.SourceFile,
  imports: Map<string, Import>
): (tag: Tag) => Category {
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

  /** A name imported from "source"; "members" are what follows it in the tag */
  function imported(from: string, found: Import, members: string[], depth: number): Category {
    const { source } = found;
    if (isListed(source, designSystem.ignore)) return "ignored";
    if (isListed(source, designSystem.packages)) return "ds";
    const namespace = found.imported === "*";
    const name = namespace ? members[0] : found.imported;
    // React.Fragment through the default import names the member, not "default"
    if (source === "react" && REACT_STRUCTURAL.includes(found.imported === "default" ? members[0] : name)) return "ignored";
    const target = resolveImport(from, source, designSystem);
    if (target === undefined) {
      return /^(\.|\/|@\/|~\/)/.test(source) || isLocalImport(source, designSystem) ? "custom" : "other";
    }
    if (isInside(target, designSystem)) return "ds";
    const module = depth < MAX_DEPTH && name !== undefined ? load(target) : null;
    return (module && exported(module, name, namespace ? members.slice(1) : members, depth + 1)) || "custom";
  }

  /** A name declared or imported in a module */
  function local(module: Module, name: string, members: string[], depth: number): Category {
    const found = module.imports.get(name);
    if (found) return imported(module.file, found, members, depth);
    const variable = variablesOf(module).get(name);
    if (!variable || depth >= MAX_DEPTH) return "custom";
    const { value, property } = variable;
    if (property === undefined) {
      if (isCreateContext(value)) return "ignored";
      const target = styledTarget(value);
      if (target) return expression(module, target, [], depth + 1) ?? "custom";
    }
    // Another name for a component, such as Form.Item or { Title } of Typography
    const taken = property === undefined ? members : [property, ...members];
    return expression(module, value, taken, depth + 1) ?? "custom";
  }

  /** A name or property chain; undefined for other expressions */
  function expression(module: Module, node: ts.Expression, members: string[], depth: number): Category | undefined {
    const names = namesOf(node);
    if (!names) return undefined;
    const [base, ...rest] = names;
    return local(module, base, [...rest, ...members], depth);
  }

  /** What a module exports under a name; undefined if it does not */
  function exported(module: Module, name: string, members: string[], depth: number): Category | undefined {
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
        const value = statement.expression;
        const alias = expression(module, value, members, depth);
        if (alias) return alias;
        const target = styledTarget(value);
        return (target && expression(module, target, [], depth)) ?? "custom";
      } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
        if (ts.isVariableStatement(statement)) {
          const declared = statement.declarationList.declarations.some((d) => declares(d.name, name));
          if (declared) return local(module, name, members, depth);
        } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
          if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? name === "default" : statement.name?.text === name) {
            return "custom";
          }
        }
      }
    }
    if (depth >= MAX_DEPTH || name === "default") return undefined;

    for (const source of stars) {
      const target = resolveImport(module.file, source, designSystem);
      if (target === undefined) continue;
      const next = load(target);
      const category = next && exported(next, name, members, depth + 1);
      if (category) return isInside(target, designSystem) ? "ds" : category;
    }
    // "export * from" a design system package cannot be looked into
    return stars.some((source) => isListed(source, designSystem.packages)) ? "ds" : undefined;
  }

  const current: Module = { file, sourceFile, imports };
  return (tag) => {
    // Context providers, consumers and contexts used as tags draw nothing
    if (/\.(Provider|Consumer)$/.test(tag.name) || /Context$/.test(tag.name)) return "ignored";
    const [base, ...members] = tag.written.split(".");
    return tag.import ? imported(file, tag.import, members, 0) : local(current, base, members, 0);
  };
}
