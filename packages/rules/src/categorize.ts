/** Where a component comes from, following local barrels and styled() wrappers */
import * as fs from "fs";
import * as ts from "typescript";
import { DesignSystem } from "@stile/types";
import { fromPackage, Import, readImports, Tag, walk } from "./ast";
import { isInside, resolveImport } from "./resolve";

export type Category = "ds" | "custom" | "other" | "ignored";

/** React exports that are used as tags but draw nothing */
const REACT_STRUCTURAL = ["Fragment", "StrictMode", "Suspense", "Profiler"];
/** Stops circular re-exports and wrappers */
const MAX_DEPTH = 10;

interface Module {
  file: string;
  sourceFile: ts.SourceFile;
  imports: Map<string, Import>;
  variables?: Map<string, ts.Expression>;
}

/** Parsed re-export files, kept for one configuration, so for one scan */
const caches = new WeakMap<DesignSystem, Map<string, Module | null>>();

function variablesOf(module: Module): Map<string, ts.Expression> {
  if (!module.variables) {
    const variables = new Map<string, ts.Expression>();
    walk(module.sourceFile, (node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        variables.set(node.name.text, node.initializer);
      }
    });
    module.variables = variables;
  }
  return module.variables;
}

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
    if (source === "react" && REACT_STRUCTURAL.includes(name)) return "ignored";
    const target = resolveImport(from, source, designSystem);
    if (target === undefined) return /^(\.|\/|@\/|~\/)/.test(source) ? "custom" : "other";
    if (isInside(target, designSystem)) return "ds";
    const module = depth < MAX_DEPTH && name !== undefined ? load(target) : null;
    return (module && exported(module, name, namespace ? members.slice(1) : members, depth + 1)) || "custom";
  }

  /** A name declared or imported in a module */
  function local(module: Module, name: string, members: string[], depth: number): Category {
    const found = module.imports.get(name);
    if (found) return imported(module.file, found, members, depth);
    const value = variablesOf(module).get(name);
    if (!value || depth >= MAX_DEPTH) return "custom";
    if (isCreateContext(value)) return "ignored";
    const target = styledTarget(value);
    if (!target) return "custom";
    const [base, ...rest] = target.getText(module.sourceFile).replace(/\s+/g, "").split(".");
    return local(module, base, rest, depth + 1);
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
        if (ts.isIdentifier(value)) return local(module, value.text, members, depth);
        const target = styledTarget(value);
        if (!target) return "custom";
        const [base, ...rest] = target.getText(module.sourceFile).replace(/\s+/g, "").split(".");
        return local(module, base, rest, depth);
      } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
        if (ts.isVariableStatement(statement)) {
          const declared = statement.declarationList.declarations.some(
            (d) => ts.isIdentifier(d.name) && d.name.text === name
          );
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
