/**
 * Builds a token file from what a project declares: CSS custom properties in
 * ":root", Tailwind 4 "@theme" blocks, the Tailwind config, and MUI, Ant Design
 * and Chakra themes.
 * Project code is parsed, never run.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as ts from "typescript";
import { readTokens, workspacePackages } from "@stile/core";
import { TokenType } from "@stile/types";
import { readThemes, ThemeToken } from "./import-theme";

const STYLE_FOLDERS = ["styles", "src", "app", "assets", "css"];
const SKIPPED = ["node_modules", "dist", "build", "out", "coverage", "public", "vendor"];
const CONFIGS = ["js", "cjs", "mjs", "ts"].map((extension) => `tailwind.config.${extension}`);
const THEME_KEYS: Record<string, TokenType> = {
  colors: "color", spacing: "spacing", fontSize: "fontSize", borderRadius: "radius",
};
const KEYWORDS = /^(|initial|inherit|unset|revert|none|transparent|current|currentcolor)$/i;

interface Declared {
  type: TokenType;
  key: string;
  value: string;
  /** The CSS variable that declares it, such as --color-primary */
  variable?: string;
  source: string;
}

interface Variable {
  value: string;
  source: string;
}

function stylesheets(folder: string, recurse: boolean): string[] {
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .sort((a, b) => Number(a.isDirectory()) - Number(b.isDirectory()) || a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        const skipped = entry.name.startsWith(".") || SKIPPED.includes(entry.name);
        return recurse && !skipped ? stylesheets(file, true) : [];
      }
      return entry.isFile() && /(?<!\.min)\.(css|scss)$/.test(entry.name) ? [file] : [];
    });
}

/** Collects the custom properties of ":root" and "@theme" blocks; the first declaration wins */
function readStylesheet(file: string, source: string, root: Map<string, Variable>, theme: Map<string, Variable>) {
  const text = fs.readFileSync(file, "utf-8");
  const lineComments = file.endsWith(".scss");
  const blocks: string[] = [];
  let buffer = "";
  let depth = 0;

  const declare = () => {
    const found = /^\s*(--[\w-]+)\s*:([\s\S]*)$/.exec(buffer);
    buffer = "";
    const selector = blocks[blocks.length - 1];
    // A ":root" inside a media query overrides the default one, as for dark mode
    if (!found || selector === undefined || blocks.some((block) => block.startsWith("@media"))) return;
    const target = /^@theme\b/.test(selector)
      ? theme
      : selector.split(",").some((part) => part.trim() === ":root") ? root : undefined;
    const value = found[2].replace(/\s*!important\s*$/, "").replace(/\s+/g, " ").trim();
    if (target && !target.has(found[1])) target.set(found[1], { value, source });
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (lineComments && !depth && char === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (char === '"' || char === "'") {
      let end = i + 1;
      while (end < text.length && text[end] !== char && text[end] !== "\n") end += text[end] === "\\" ? 2 : 1;
      buffer += text.slice(i, end + 1);
      i = end;
    } else if (char === "{" && !depth) {
      blocks.push(buffer.trim());
      buffer = "";
    } else if ((char === ";" || char === "}") && !depth) {
      declare();
      if (char === "}") blocks.pop();
    } else {
      if (char === "(") depth++;
      else if (char === ")" && depth) depth--;
      buffer += char;
    }
  }
}

/** The theme entries of a Tailwind config, as far as they are written as literals */
function readConfig(file: string, source: string): Declared[] {
  const tree = ts.createSourceFile(file, fs.readFileSync(file, "utf-8"), ts.ScriptTarget.Latest, true);
  const constants = new Map<string, ts.Expression>();
  let exported: ts.Expression | undefined;

  for (const statement of tree.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && initializer) constants.set(name.text, initializer);
      }
    } else if (ts.isExportAssignment(statement)) {
      exported = statement.expression;
    } else if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression)) {
      const { left, operatorToken, right } = statement.expression;
      if (operatorToken.kind === ts.SyntaxKind.EqualsToken && left.getText() === "module.exports") exported = right;
    }
  }

  /** Looks through constants, type assertions and wrappers such as defineConfig({...}) */
  const unwrap = (node: ts.Expression | undefined, seen = new Set<string>()): ts.Expression | undefined => {
    if (!node) return undefined;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
      return unwrap(node.expression, seen);
    }
    if (ts.isCallExpression(node)) {
      // defineConfig({...}) passes its object on; rem(24) makes a value that cannot be read
      const argument = unwrap(node.arguments[0], seen);
      return argument && ts.isObjectLiteralExpression(argument) ? argument : undefined;
    }
    if (ts.isIdentifier(node) && !seen.has(node.text)) {
      return unwrap(constants.get(node.text), seen.add(node.text));
    }
    return node;
  };

  const properties = (node: ts.Expression | undefined): Array<[string, ts.Expression]> => {
    const object = unwrap(node);
    if (!object || !ts.isObjectLiteralExpression(object)) return [];
    return object.properties.flatMap((property): Array<[string, ts.Expression]> => {
      if (ts.isShorthandPropertyAssignment(property)) return [[property.name.text, property.name]];
      if (!ts.isPropertyAssignment(property)) return [];
      const { name } = property;
      return ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)
        ? [[name.text, property.initializer]]
        : [];
    });
  };
  const property = (node: ts.Expression | undefined, key: string) =>
    properties(node).find(([name]) => name === key)?.[1];

  const literal = (node: ts.Expression | undefined): string | undefined => {
    const value = unwrap(node);
    if (!value) return undefined;
    // fontSize: ["1rem", { lineHeight: "1.5rem" }]
    if (ts.isArrayLiteralExpression(value)) return literal(value.elements[0]);
    return ts.isStringLiteralLike(value) || ts.isNumericLiteral(value) ? value.text : undefined;
  };

  const declared: Declared[] = [];
  const walk = (node: ts.Expression, type: TokenType, keys: string[]) => {
    const value = literal(node);
    if (value !== undefined) {
      // "primary.DEFAULT" is written as primary
      const names = keys.length > 1 && keys[keys.length - 1] === "DEFAULT" ? keys.slice(0, -1) : keys;
      declared.push({ type, key: names.join("-"), value, source });
      return;
    }
    for (const [key, child] of properties(node)) walk(child, type, [...keys, key]);
  };

  const theme = property(exported, "theme");
  // "extend" first: it wins over the same name outside it
  for (const section of [property(theme, "extend"), theme]) {
    for (const [key, type] of Object.entries(THEME_KEYS)) {
      for (const [name, child] of properties(property(section, key))) walk(child, type, [name]);
    }
  }
  return declared;
}

/** shadcn writes colors as the arguments of hsl(): "222.2 47.4% 11.2%" */
const TRIPLET = /^-?\d*\.?\d+(deg)?[ ,]+\d*\.?\d+%[ ,]+\d*\.?\d+%$/;
const COLOR = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(.*\)|black|white)$/i;
const LENGTH = /^(-?\d*\.?\d+(px|rem|em|pt|%)?|(calc|clamp|min|max)\(.*\))$/i;

const asColor = (value: string) => (TRIPLET.test(value) ? `hsl(${value})` : value);

/** The group and name of a custom property, if it is one a token group takes */
function classify(variable: string, value: string): { type: TokenType; key: string } | undefined {
  const name = variable.slice(2);
  // "--text-lg--line-height" belongs to another token; "--color-*" resets a namespace
  if (name.includes("--") || KEYWORDS.test(value)) return undefined;
  const color = COLOR.test(value) || TRIPLET.test(value);
  const length = LENGTH.test(value) || value.startsWith("var(");

  let found: RegExpExecArray | null;
  if ((found = /^color-(.+)$/.exec(name))) return { type: "color", key: found[1] };
  if ((found = /^(?:radius|rounded|border-radius)(?:-(.+))?$/.exec(name))) {
    return length ? { type: "radius", key: found[1] ?? "DEFAULT" } : undefined;
  }
  if ((found = /^(?:spacing|space)-(.+)$/.exec(name))) {
    return length ? { type: "spacing", key: found[1] } : undefined;
  }
  if ((found = /^(?:font-size|text)-(.+)$/.exec(name)) && LENGTH.test(value)) {
    return { type: "fontSize", key: found[1] };
  }
  if (color) return { type: "color", key: name };
  return /.-radius$/.test(name) && length ? { type: "radius", key: name } : undefined;
}

/** "var(--x)", "hsl(var(--x))" and "rgb(var(--x) / <alpha-value>)" only pass --x on */
const WRAPPER = /^(?:var\(\s*(--[\w-]+)\s*\)|[a-z]+\(\s*var\(\s*(--[\w-]+)\s*\)\s*(?:\/\s*<alpha-value>\s*)?\))$/i;

/** Replaces var() with what the stylesheets declare; an unknown variable stays as written */
function resolve(value: string, variables: Map<string, Variable>, seen: string[] = []): string {
  return value
    .replace(/\s*\/\s*<alpha-value>/g, "")
    .replace(/var\(\s*(--[\w-]+)\s*\)/g, (written, name: string) => {
      const found = variables.get(name);
      return found && !seen.includes(name) ? resolve(found.value, variables, [...seen, name]) : written;
    });
}

interface Leaf {
  $value: string;
  $aliases?: string[];
}

/** A group of tokens, or a token */
type Node = { [key: string]: any };

/**
 * Adds a theme's token under its group, unless the name is taken. Where a token
 * stands in the way of a group, the name is written as one key.
 */
function place(tokens: Node, { type, path: keys, value, variable }: ThemeToken): boolean {
  const leaf = (aliases: Array<string | undefined>) => {
    const names = aliases.filter(Boolean);
    return { $value: value, ...(names.length ? { $aliases: names } : {}) };
  };
  const group: Node = (tokens[type] ??= {});
  let node = group;
  for (const [index, key] of keys.entries()) {
    const last = index === keys.length - 1;
    const child: Node | undefined = Object.prototype.hasOwnProperty.call(node, key) ? node[key] : undefined;
    if (child && "$value" in child !== last) break;
    if (last) {
      if (child) return false;
      // Dots separate the parts of a token name, so a key such as 0.5 needs an alias
      const dotted = keys.some((part) => part.includes("."));
      node[key] = leaf([variable, dotted ? keys.join(".") : undefined]);
      return true;
    }
    node = node[key] = child ?? {};
  }
  const flat = keys.join("-");
  if (Object.prototype.hasOwnProperty.call(group, flat)) return false;
  group[flat] = leaf([variable]);
  return true;
}

function build(root: string): { tokens: Node; sources: string[] } | undefined {
  const folders = [...new Set([root, ...workspacePackages(root).map((entry) => entry.folder)])];
  const relative = (file: string) => path.relative(root, file).split(path.sep).join("/");
  const rootVariables = new Map<string, Variable>();
  const themeVariables = new Map<string, Variable>();
  const configured: Declared[] = [];

  const files = folders.flatMap((folder) => [
    ...stylesheets(folder, false),
    ...STYLE_FOLDERS.flatMap((name) => stylesheets(path.join(folder, name), true)),
  ]);
  for (const file of new Set(files)) readStylesheet(file, relative(file), rootVariables, themeVariables);
  for (const folder of folders) {
    for (const file of CONFIGS.map((name) => path.join(folder, name))) {
      if (fs.existsSync(file)) configured.push(...readConfig(file, relative(file)));
    }
  }

  const variables = new Map([...themeVariables, ...rootVariables]);
  const fromVariables = (declarations: Map<string, Variable>): Declared[] =>
    [...declarations].flatMap(([variable, { value, source }]) => {
      const found = classify(variable, resolve(value, variables, [variable]));
      return found ? [{ ...found, value, variable, source }] : [];
    });

  const theme = [...fromVariables(themeVariables), ...configured];
  // A variable that a theme entry passes on is that token, not a second one
  const passed = (value: string) => {
    const found = WRAPPER.exec(value);
    return found?.[1] ?? found?.[2];
  };
  const consumed = new Set(theme.map((entry) => passed(entry.value)));
  const plain = fromVariables(rootVariables).filter((entry) => !consumed.has(entry.variable));

  const groups = new Map<TokenType, Map<string, Leaf>>();
  const sources = new Set<string>();
  for (const { type, key, value, variable, source } of [...theme, ...plain]) {
    const resolved = resolve(value, variables, variable ? [variable] : []);
    const written = type === "color" ? asColor(resolved) : resolved;
    if (!key || key.startsWith("$") || KEYWORDS.test(written)) continue;

    const group = groups.get(type) ?? new Map<string, Leaf>();
    groups.set(type, group);
    const leaf = group.get(key) ?? { $value: written };
    group.set(key, leaf);
    sources.add(source);

    // The names code uses that the token's own name does not say
    const through = passed(value);
    const aliases = [
      variable,
      through,
      // Dots separate the parts of a token name, so p-0.5 needs its own
      key.includes(".") ? key : undefined,
      type === "radius" && key === "DEFAULT" ? "rounded" : undefined,
    ].filter((alias): alias is string => Boolean(alias));
    if (through && rootVariables.has(through)) sources.add((rootVariables.get(through) as Variable).source);
    if (aliases.length) leaf.$aliases = [...new Set([...(leaf.$aliases ?? []), ...aliases])];
  }

  const tokens: Node = Object.fromEntries([...groups].map(([type, group]) => [type, Object.fromEntries(group)]));
  for (const token of readThemes(root)) if (place(tokens, token)) sources.add(token.source);
  if (!Object.keys(tokens).length) return undefined;
  return { tokens, sources: [...sources].sort() };
}

/** Fails rather than hand out a token file that a scan would reject */
function verify(tokens: object): void {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "stile-tokens-"));
  try {
    const file = path.join(folder, "tokens.json");
    fs.writeFileSync(file, JSON.stringify(tokens));
    readTokens(file);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** The token file for the project in "root" and the files it comes from; nothing if it declares no tokens */
export function importTokens(root: string): { tokens: object; sources: string[] } | undefined {
  const result = build(path.resolve(root));
  if (result) verify(result.tokens);
  return result;
}
