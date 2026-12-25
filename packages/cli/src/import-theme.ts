/**
 * The tokens of MUI, Ant Design and Chakra themes written in JavaScript or
 * TypeScript. Project code is parsed, never run or required: constants and imports
 * are followed between the project's files, and what cannot be read that way is
 * left out. Token names are the ones the tokens rule matches code against.
 */
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";
import { readAliases, readPackageAliases, workspacePackages } from "@stile/core";
import { resolveImport } from "@stile/rules";
import { TokenType } from "@stile/types";

export interface ThemeToken {
  type: TokenType;
  /** The name below the group, such as ["primary", "main"] */
  path: string[];
  value: string;
  source: string;
  /** The CSS variable the library writes for it */
  variable?: string;
}

const SCRIPT = /(?<!\.d|\.test|\.spec|\.stories)\.[cm]?[jt]sx?$/;
const SKIPPED = ["node_modules", "dist", "build", "out", "coverage", "public", "vendor", "test", "tests", "__tests__", "__mocks__", "e2e", "cypress"];
const MAYBE_THEME = /createTheme|createMuiTheme|extendTheme|extendBaseTheme|defineConfig|createSystem|ConfigProvider|ThemeConfig/;
const UI_PACKAGE = /['"](@mui|@material-ui|@chakra-ui|antd)[/'"]/;
/** How many names and imports are followed to reach a value */
const MAX_HOPS = 12;
/** Calls that hand their first argument on, at most adding keys to it */
const PASSES_ON = /^(Object\.freeze|createPaletteChannel|defineConfig|defineTokens|defineSemanticTokens)$/;

/** What the source says a value is: a literal and where it is written, or the properties of an object */
type Value = { value: string | number; source: string } | Map<string, Value>;
type Tree = Map<string, Value>;

const isTree = (value: Value | undefined): value is Tree => value instanceof Map;
const at = (value: Value | undefined, ...keys: string[]): Value | undefined =>
  keys.reduce((found, key) => (isTree(found) ? found.get(key) : undefined), value);

const keyOf = (name: ts.PropertyName): string | undefined =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : undefined;

/** Where an imported name comes from, if "local" is one */
function imported(file: ts.SourceFile, local: string): { from: string; name: string } | undefined {
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name?.text === local) return { from, name: "default" };
    const bindings = clause?.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      if (bindings.name.text === local) return { from, name: "*" };
    } else {
      const found = bindings.elements.find((element) => element.name.text === local);
      if (found) return { from, name: (found.propertyName ?? found.name).text };
    }
  }
  return undefined;
}

/** Reads values out of the project's source files */
function evaluator(root: string) {
  const folders = [...new Set([root, ...workspacePackages(root).map((entry) => entry.folder)])];
  const designSystem = { packages: [], ignore: [], tokens: [], aliases: [...readAliases(folders), ...readPackageAliases(root, folders)] };
  const files = new Map<string, ts.SourceFile>();
  const known = new Map<ts.Node, Value | undefined>();

  const parse = (file: string, text = fs.readFileSync(file, "utf-8")): ts.SourceFile => {
    let tree = files.get(file);
    if (!tree) files.set(file, (tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)));
    return tree;
  };

  /** The project file an import names */
  const target = (from: ts.SourceFile, specifier: string): ts.SourceFile | undefined => {
    const file = resolveImport(from.fileName, specifier, designSystem);
    if (!file || !SCRIPT.test(file)) return undefined;
    const inside = path.relative(root, file);
    return inside.startsWith("..") || inside.split(path.sep).includes("node_modules") ? undefined : parse(file);
  };

  /** What a file exports under a name */
  const exported = (file: ts.SourceFile, name: string, hops: number): Value | undefined => {
    if (hops > MAX_HOPS) return undefined;
    for (const statement of file.statements) {
      if (ts.isExportAssignment(statement)) {
        if (name === "default") return evaluate(statement.expression, hops);
      } else if (ts.isVariableStatement(statement)) {
        const isExported = statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
        const declares = statement.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name);
        if (isExported && declares) return named(file, name, hops);
      } else if (ts.isExportDeclaration(statement)) {
        const from = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text : undefined;
        const next = from === undefined ? undefined : target(file, from);
        if (!statement.exportClause) {
          const found = next && name !== "default" ? exported(next, name, hops + 1) : undefined;
          if (found !== undefined) return found;
        } else if (ts.isNamedExports(statement.exportClause)) {
          const element = statement.exportClause.elements.find((e) => e.name.text === name);
          if (!element) continue;
          const local = (element.propertyName ?? element.name).text;
          if (from === undefined) return named(file, local, hops);
          return next && exported(next, local, hops + 1);
        }
      }
    }
    return undefined;
  };

  /** What a name means in a scope: a constant or an import; parameters and "let" are unknown */
  const named = (scope: ts.Node, name: string, hops: number): Value | undefined => {
    if (hops > MAX_HOPS) return undefined;
    for (let node: ts.Node | undefined = scope; node; node = node.parent) {
      if (ts.isFunctionLike(node) && node.parameters.some((p) => p.name.getText().split(/[^\w$]+/).includes(name))) {
        return undefined;
      }
      if (!(ts.isSourceFile(node) || ts.isBlock(node))) continue;
      for (const statement of node.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
          const constant = statement.declarationList.flags & ts.NodeFlags.Const;
          return constant && declaration.initializer ? evaluate(declaration.initializer, hops + 1) : undefined;
        }
      }
    }
    const file = scope.getSourceFile();
    const found = imported(file, name);
    const next = found && found.name !== "*" ? target(file, found.from) : undefined;
    return next && exported(next, (found as { name: string }).name, hops + 1);
  };

  const member = (node: ts.Expression, key: string, hops: number): Value | undefined => {
    // import * as colors from "./colors"
    if (ts.isIdentifier(node)) {
      const found = imported(node.getSourceFile(), node.text);
      const next = found?.name === "*" ? target(node.getSourceFile(), found.from) : undefined;
      if (next) return exported(next, key, hops + 1);
    }
    return at(evaluate(node, hops), key);
  };

  const literal = (node: ts.Node, value: string | number): Value => ({
    value,
    source: path.relative(root, node.getSourceFile().fileName).split(path.sep).join("/"),
  });

  const compute = (node: ts.Expression, hops: number): Value | undefined => {
    if (ts.isStringLiteralLike(node)) return literal(node, node.text);
    if (ts.isNumericLiteral(node)) return literal(node, Number(node.text));
    if (ts.isIdentifier(node)) return named(node, node.text, hops);
    if (
      ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)
    ) return evaluate(node.expression, hops);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
      return ts.isNumericLiteral(node.operand) ? literal(node, -Number(node.operand.text)) : undefined;
    }
    if (ts.isPropertyAccessExpression(node)) return member(node.expression, node.name.text, hops);
    if (ts.isElementAccessExpression(node)) {
      const key = evaluate(node.argumentExpression, hops);
      return key && !isTree(key) ? member(node.expression, String(key.value), hops) : undefined;
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      for (const span of node.templateSpans) {
        const part = evaluate(span.expression, hops);
        if (!part || isTree(part)) return undefined;
        text += `${part.value}${span.literal.text}`;
      }
      return literal(node, text);
    }
    if (ts.isArrayLiteralExpression(node)) {
      return new Map(node.elements.flatMap((element, index): Array<[string, Value]> => {
        const value = evaluate(element, hops);
        return value === undefined ? [] : [[String(index), value]];
      }));
    }
    if (ts.isObjectLiteralExpression(node)) {
      const result: Tree = new Map();
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) {
          const spread = evaluate(property.expression, hops);
          if (isTree(spread)) for (const [key, value] of spread) result.set(key, value);
          continue;
        }
        const { name } = property;
        const computed = name && ts.isComputedPropertyName(name) ? evaluate(name.expression, hops) : undefined;
        const key = computed && !isTree(computed) ? String(computed.value) : name && keyOf(name);
        if (key === undefined) continue;
        const value = ts.isPropertyAssignment(property)
          ? evaluate(property.initializer, hops)
          : ts.isShorthandPropertyAssignment(property) ? named(property, key, hops) : undefined;
        // A property that cannot be read still replaces what a spread gave
        if (value === undefined) result.delete(key);
        else result.set(key, value);
      }
      return result;
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      const [first] = node.arguments;
      if (!first) return undefined;
      if (PASSES_ON.test(callee)) return evaluate(first, hops);
      // pxToRem(14) is 14px written in rem
      if (/(^|\.)pxToRem$/.test(callee)) {
        const size = evaluate(first, hops);
        return size && !isTree(size) && typeof size.value === "number" ? literal(node, `${size.value}px`) : undefined;
      }
    }
    return undefined;
  };

  const evaluate = (node: ts.Expression, hops = 0): Value | undefined => {
    if (!known.has(node)) {
      // Also ends constants that refer to each other
      known.set(node, undefined);
      known.set(node, compute(node, hops));
    }
    return known.get(node);
  };

  return { parse, evaluate };
}

type Library = "mui" | "antd" | "chakra";
interface Theme {
  library: Library;
  value: Value;
}

/** The themes a file hands to one of the libraries */
function themesOf(file: ts.SourceFile, evaluate: (node: ts.Expression) => Value | undefined): Theme[] {
  const themes: Theme[] = [];
  const add = (library: Library, node: ts.Expression) => {
    const value = evaluate(node);
    if (value !== undefined) themes.push({ library, value });
  };
  const from = (name: string, names: RegExp, module: RegExp) => {
    const found = imported(file, name);
    return found !== undefined && names.test(found.name) && module.test(found.from);
  };
  const isThemeConfig = (type: ts.TypeNode | undefined) =>
    type !== undefined && from(type.getText(), /^ThemeConfig$/, /^antd($|\/)/);

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (from(name, /^(createTheme|createMuiTheme|extendTheme|experimental_extendTheme)$/, /^@(mui|material-ui)\//)) {
        node.arguments.forEach((argument) => add("mui", argument));
      } else if (from(name, /^(extendTheme|extendBaseTheme|defineConfig|createSystem)$/, /^@chakra-ui\//)) {
        node.arguments.forEach((argument) => add("chakra", argument));
      }
    } else if (ts.isJsxAttribute(node) && node.name.getText() === "theme") {
      const tag = node.parent.parent.tagName.getText();
      const value = node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression : undefined;
      if (value && from(tag, /^ConfigProvider$/, /^antd($|\/)/)) add("antd", value);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      if (isThemeConfig(node.type)) add("antd", node.initializer);
    } else if (ts.isSatisfiesExpression(node) || ts.isAsExpression(node)) {
      if (isThemeConfig(node.type)) add("antd", node.expression);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return themes;
}

const COLOR = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^$]*\)|black|white)$/i;
const LENGTH = /^(0|-?\d*\.?\d+(px|rem|em|pt|%)|(calc|clamp|min|max)\(.*\))$/i;

/** A number is pixels in all three libraries */
const length = (value: string | number) =>
  typeof value === "number" ? `${value}px` : LENGTH.test(value) ? value : undefined;
const color = (value: string | number) => (typeof value === "string" && COLOR.test(value) ? value : undefined);
const FORMATS: Record<TokenType, (value: string | number) => string | undefined> = {
  color, spacing: length, fontSize: length, radius: length,
};

const kebab = (name: string) => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "-").toLowerCase();

const ANT_NAME = /^(color(?=[A-Z])|borderRadius|fontSize|padding|margin)([A-Z0-9]\w*)?$/;
const ANT_TYPES: Record<string, TokenType> = {
  color: "color", borderRadius: "radius", fontSize: "fontSize", padding: "spacing", margin: "spacing",
};
const CHAKRA_GROUPS: Record<string, TokenType> = {
  colors: "color", space: "spacing", spacing: "spacing", fontSizes: "fontSize", radii: "radius",
};

type Add = (type: TokenType, path: string[], value: Value | undefined, variable?: string) => void;

/** Every literal below a node, named by the keys that lead to it */
function leaves(node: Value | undefined, visit: (path: string[], value: Value) => void, keys: string[] = []): void {
  if (isTree(node)) for (const [key, child] of node) leaves(child, visit, [...keys, key]);
  else if (node && keys.length) visit(keys, node);
}

function readMui(theme: Tree, add: Add): void {
  const palette = at(theme, "colorSchemes", "light", "palette") ?? at(theme, "palette");
  // MUI writes CSS variables such as --mui-palette-primary-main; "cssVarPrefix" replaces "mui"
  const declared = at(theme, "cssVariables", "cssVarPrefix") ?? theme.get("cssVarPrefix");
  const prefix = declared && !isTree(declared) ? String(declared.value) : "mui";
  const variable = (...names: string[]) => `--${[prefix, ...names].filter(Boolean).join("-")}`;
  leaves(palette, (keys, value) => add("color", keys, value, variable("palette", ...keys)));
  const typography = theme.get("typography");
  if (isTree(typography)) {
    for (const [variant, style] of typography) add("fontSize", [variant], at(style, "fontSize"));
  }
  add("radius", ["borderRadius"], at(theme, "shape", "borderRadius"), variable("shape", "borderRadius"));
  const spacing = theme.get("spacing");
  // A number is the unit that theme.spacing(1) stands for; a list is the scale itself
  if (isTree(spacing)) for (const [step, value] of spacing) add("spacing", [step], value);
  else add("spacing", ["1"], spacing);
}

function readAnt(theme: Tree, add: Add): void {
  const token = theme.get("token");
  if (!isTree(token)) return;
  for (const [name, value] of token) {
    const found = ANT_NAME.exec(name);
    if (!found) continue;
    const [, group, size] = found;
    const key = size ? kebab(size) : "base";
    // Padding and margin share the spacing group, so their names say which
    add(ANT_TYPES[group], [group === "padding" || group === "margin" ? `${group}-${key}` : key], value);
  }
}

/**
 * A scale of Chakra tokens. Version 3 writes each as { value: "#000" }, and a
 * semantic token may vary by condition: { base or default: "#000", _dark: "#fff" }
 */
function scale(node: Value | undefined, visit: (path: string[], value: Value) => void, keys: string[] = []): void {
  const written = at(node, "value") ?? node;
  const conditional = isTree(written) && [...written.keys()].some((key) => key.startsWith("_"));
  const value = conditional ? at(written, "base") ?? at(written, "default") : written;
  if (isTree(value)) {
    for (const [key, child] of value) {
      // "brand.DEFAULT" is written as brand
      if (!key.startsWith("_")) scale(child, visit, key === "DEFAULT" && keys.length ? keys : [...keys, key]);
    }
  } else if (value && keys.length) visit(keys, value);
}

/** Version 2 lists the scales in the theme; version 3 under theme.tokens and theme.semanticTokens */
function readChakra(config: Tree, add: Add): void {
  const theme: Value = config.get("theme") ?? config;
  for (const section of [theme, at(theme, "tokens"), at(theme, "semanticTokens")]) {
    for (const [group, type] of Object.entries(CHAKRA_GROUPS)) {
      scale(at(section, group), (keys, value) => add(type, keys, value));
    }
  }
}

const READERS = { mui: readMui, antd: readAnt, chakra: readChakra };

function scripts(folder: string): string[] {
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) return entry.name.startsWith(".") || SKIPPED.includes(entry.name) ? [] : scripts(file);
      return entry.isFile() && SCRIPT.test(entry.name) ? [file] : [];
    });
}

/** The tokens of the themes in the project; where two declare a name, the first one wins */
export function readThemes(root: string): ThemeToken[] {
  const { parse, evaluate } = evaluator(root);
  const themes = scripts(root).flatMap((file) => {
    const text = fs.readFileSync(file, "utf-8");
    return MAYBE_THEME.test(text) && UI_PACKAGE.test(text) ? themesOf(parse(file, text), evaluate) : [];
  });
  // A theme for dark mode only comes after the default one
  const dark = ({ value }: Theme) => Number((at(value, "palette", "mode") as { value?: unknown })?.value === "dark");
  themes.sort((a, b) => dark(a) - dark(b));

  const found: ThemeToken[] = [];
  const add: Add = (type, keys, value, variable) => {
    if (!value || isTree(value) || keys.some((key) => !key || key.startsWith("$"))) return;
    const written = FORMATS[type](value.value);
    if (written !== undefined) found.push({ type, path: keys, value: written, source: value.source, variable });
  };
  for (const { library, value } of themes) if (isTree(value)) READERS[library](value, add);
  return found;
}
