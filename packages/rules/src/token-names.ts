/** The names code uses for a token: CSS variables, theme paths and class suffixes */
import { Token, TokenType } from "@stile/types";

/** "color.primary.main" is also written as primary-main and primary */
function shortNames(token: Token): string[] {
  const [, ...path] = token.name.split(".");
  const names = [path.join("-")];
  if (path.length > 1 && /^(main|default)$/i.test(path[path.length - 1])) names.push(path.slice(0, -1).join("-"));
  return names;
}

/** The token a CSS variable such as --color-primary, --primary or an alias stands for */
export function tokenForVariable(variable: string, tokens: Token[]): Token | undefined {
  const full = (t: Token) => [t.name, ...(/\.(main|default)$/i.test(t.name) ? [t.name.replace(/\.\w+$/, "")] : [])];
  return (
    tokens.find((t) => full(t).some((name) => `--${name.replace(/\./g, "-")}` === variable)) ??
    tokens.find((t) => t.aliases?.includes(variable)) ??
    // A value such as hsl(var(--primary)) says which variable holds the token
    tokens.find((t) => t.value.includes(`var(${variable})`)) ??
    // Without the type, only colors are unambiguous
    tokens.find((t) => t.type === "color" && shortNames(t).some((name) => `--${name}` === variable))
  );
}

/** The token a $variable or @variable stands for */
export function tokenForPreprocessor(variable: string, tokens: Token[]): Token | undefined {
  return tokens.find((t) => t.aliases?.includes(variable)) ?? tokenForVariable(`--${variable.slice(1)}`, tokens);
}

/** The token a utility class refers to; "name" is what follows the utility, as in bg-<name> */
export function tokenForClass(className: string, name: string, type: TokenType, tokens: Token[]): Token | undefined {
  const candidates = tokens.filter((t) => t.type === type);
  return (
    candidates.find((t) => t.aliases?.includes(className)) ??
    candidates.find((t) => shortNames(t).includes(name)) ??
    candidates.find((t) => t.aliases?.includes(name)) ??
    // Token names that already carry the utility, such as color.bg-emphasis
    candidates.find((t) => shortNames(t).includes(className))
  );
}

export interface Reference {
  category: TokenType;
  /** The token's name, or the path as written if the token file does not have it */
  name: string;
}

const GROUPS: Record<string, TokenType> = {
  palette: "color", colors: "color",
  spacing: "spacing", space: "spacing",
  typography: "fontSize", fontSizes: "fontSize",
  shape: "radius", radii: "radius", radius: "radius", borderRadius: "radius",
};

/** Ant Design names: colorPrimary, borderRadiusLG, paddingSM, fontSize */
const ANT_NAME = /^(color|borderRadius|fontSize|padding|margin)([A-Z0-9]\w*)?$/;
const ANT_TYPES: Record<string, TokenType> = {
  color: "color", borderRadius: "radius", fontSize: "fontSize", padding: "spacing", margin: "spacing",
};

const lower = (text: string) => text.toLowerCase();

function named(type: TokenType, wanted: string[], tokens: Token[]): Token | undefined {
  const names = wanted.map(lower);
  return tokens.find((t) => t.type === type && shortNames(t).some((name) => names.includes(lower(name))));
}

/** What a property access such as theme.palette.primary.main or token.colorPrimary refers to */
export function reference(path: string[], tokens: Token[]): Reference | undefined {
  const joined = path.join(".");
  const found =
    tokens.find((t) => t.aliases?.some((alias) => joined === alias || joined.endsWith(`.${alias}`))) ??
    tokens.find((t) => `.${joined}`.endsWith(`.${t.name}`));
  if (found) return { category: found.type, name: found.name };

  const root = path.findIndex((segment) => /^(theme|token|tokens)$/.test(segment));
  if (root < 0) return undefined;
  let rest = path.slice(root + 1);
  if (rest[0] === "vars" || rest[0] === "token") rest = rest.slice(1);
  const [first, ...members] = rest;
  if (!first) return undefined;

  const ant = ANT_NAME.exec(first);
  if (ant && !members.length && !(ant[1] === "color" && !ant[2])) {
    const type = ANT_TYPES[ant[1]];
    const size = ant[2] ?? "base";
    const kebab = size.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "-");
    return { category: type, name: named(type, [size, kebab, `${ant[1]}-${kebab}`], tokens)?.name ?? joined };
  }

  // "tokens.color.nope" is a mistyped token, not a theme reference
  if (path[root] !== "theme" || !Object.prototype.hasOwnProperty.call(GROUPS, first)) return undefined;
  if (first === "typography") {
    // Weights and families are not covered
    if (/^font(Weight|Family|SecondaryFamily)/.test(members[0] ?? "")) return undefined;
    // theme.typography.h4.fontSize is the h4 size
    if (members.length > 1 && members[members.length - 1] === "fontSize") members.pop();
  }
  const category = GROUPS[first];
  const match = members.length ? named(category, [members.join("-")], tokens) : undefined;
  return { category, name: match?.name ?? joined };
}
