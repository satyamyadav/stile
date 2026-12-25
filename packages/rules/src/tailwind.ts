/** What a Tailwind class says about tokens */
import { Token, TokenType } from "@stile/types";
import { tokenForClass } from "./token-names";
import { scanValue, tokenFor } from "./style-values";

export interface ClassValue {
  category: TokenType;
  /** The hardcoded value or the token's name */
  value: string;
  status: "token" | "hardcoded";
}

const SPACING = /^(?:[pm][xytrblse]?|gap(?:-[xy])?|space-[xy])$/;
/** Sizes and offsets are mostly layout dimensions no spacing token is meant for */
const SIZE = /^(?:w|h|min-[wh]|max-[wh]|size|top|left|right|bottom|inset(?:-[xy])?)$/;
const LONE_LENGTH = /^-?\d*\.?\d+(?:px|rem|em|pt)$/;
const RADIUS = /^rounded(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee))?$/;
const COLOR = /^(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|shadow|decoration|accent|caret|divide|placeholder)$/;
const UTILITY = /^(space-[xy]|gap-[xy]|gap|ring-offset|border-[xytrblse]|rounded-(?:tl|tr|bl|br|ss|se|es|ee|[trblse])|[a-z]+)(?:-(.+))?$/;
/** Numbered shades only: black and white are keywords, like transparent, unless a token names them */
const PALETTE = /^(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950))$/;
const LENGTH = /^-?\d*\.?\d+(?:px|rem|em|pt|%|vw|vh)$/;

/** The utility without its variants: "dark:hover:!bg-red-500" is "bg-red-500" */
function utility(className: string): string {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < className.length; i++) {
    if (className[i] === "[" || className[i] === "(") depth++;
    else if (className[i] === "]" || className[i] === ")") depth--;
    else if (className[i] === ":" && !depth) start = i + 1;
  }
  return className.slice(start).replace(/^!|!$/g, "").replace(/^-/, "");
}

/** Values of a class inside brackets, as in p-[13px] */
function arbitrary(prefix: string, content: string, tokens: Token[]): ClassValue[] {
  const hint = /^([a-z-]+):(?!\/)/.exec(content);
  const value = (hint ? content.slice(hint[0].length) : content).replace(/_/g, " ");
  // Reported only where a spacing token has the value, so that it can be fixed
  if (SIZE.test(prefix)) {
    if (LONE_LENGTH.test(value)) {
      return tokenFor(value, "spacing", tokens) ? [{ category: "spacing", value, status: "hardcoded" }] : [];
    }
    return /^(?:var\(|--)/.test(value)
      ? scanValue(value, "spacing", tokens)
          .filter((m) => m.token && tokens.some((t) => t.type === "spacing" && t.name === m.token))
          .map((m) => ({ category: "spacing", value: m.token as string, status: "token" }))
      : [];
  }
  let category: TokenType | undefined;
  if (SPACING.test(prefix)) category = "spacing";
  else if (RADIUS.test(prefix)) category = "radius";
  else if (prefix === "text" && (hint?.[1] === "length" || LENGTH.test(value))) category = "fontSize";
  else if (COLOR.test(prefix)) category = "color";
  if (!category) return [];
  if (/(?:var|theme)\(|^--/.test(value)) {
    const [match] = scanValue(value, category, tokens).filter((m) => m.token);
    return [{ category, value: match?.token ?? value, status: "token" }];
  }
  return scanValue(value, category, tokens).map((match) => ({ category, value: match.value, status: "hardcoded" }));
}

export function classValues(className: string, tokens: Token[]): ClassValue[] {
  const plain = utility(className);
  const bracket = /^([a-z][a-z-]*?)-[[(](.+)[\])](?:\/[\w.[\]%]+)?$/.exec(plain);
  if (bracket) {
    // bg-(--brand) is short for bg-[var(--brand)]
    const content = plain.includes(`-(`) && bracket[2].startsWith("--") ? `var(${bracket[2]})` : bracket[2];
    return arbitrary(bracket[1], content, tokens);
  }
  const found = UTILITY.exec(plain.replace(/\/(?:\d+|\[[^\]]*\])$/, ""));
  if (!found) return [];
  const [whole, prefix, name = ""] = found;
  const use = (category: TokenType, value: string): ClassValue[] => [{ category, value, status: "token" }];

  if (SPACING.test(prefix)) {
    const token = tokenForClass(whole, name, "spacing", tokens);
    if (token) return use("spacing", token.name);
    return name === "px" || (/^\d+(\.5)?$/.test(name) && Number(name) !== 0) ? use("spacing", whole) : [];
  }
  if (RADIUS.test(prefix)) {
    const token = tokenForClass(whole, name, "radius", tokens);
    return token ? use("radius", token.name) : [];
  }
  if (!COLOR.test(prefix)) return [];
  const color = tokenForClass(whole, name, "color", tokens);
  if (color) return use("color", color.name);
  if (PALETTE.test(name)) return [{ category: "color", value: whole, status: "hardcoded" }];
  const size = prefix === "text" ? tokenForClass(whole, name, "fontSize", tokens) : undefined;
  return size ? use("fontSize", size.name) : [];
}
