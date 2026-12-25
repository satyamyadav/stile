/** What counts as a hardcoded value or a token reference inside a style value */
import { Token, TokenType } from "@stile/types";
import { reference, tokenForPreprocessor, tokenForVariable } from "./token-names";

const COLOR_PROPS = /^(color|bg|background|backgroundColor|backgroundImage|border|border(Top|Right|Bottom|Left|Block|Inline)(Start|End)?|border\w*Color|outline|outlineColor|fill|stroke|boxShadow|textShadow|shadowColor|textColor|tintColor|caretColor|accentColor|textDecorationColor)$/;
const SPACING_PROPS = /^((padding|margin)(Top|Right|Bottom|Left|Horizontal|Vertical|Start|End|(Block|Inline)(Start|End)?)?|gap|rowGap|columnGap|gridGap|gridRowGap|gridColumnGap)$/;
const RADIUS_PROPS = /^border(\w*)Radius$|^radius$/;

export const camelCase = (name: string) => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** The token category a style property takes, if it is one that is covered */
export function categoryOf(property: string): TokenType | undefined {
  const name = camelCase(property);
  if (RADIUS_PROPS.test(name)) return "radius";
  // Only the size of a "font" shorthand is covered: see fontSizePart
  if (name === "fontSize" || name === "font") return "fontSize";
  if (SPACING_PROPS.test(name)) return "spacing";
  return COLOR_PROPS.test(name) ? "color" : undefined;
}

/** The size in a "font" shorthand: what follows "/" is the line height and the family */
export const fontSizePart = (value: string) => value.split("/")[0];

/** CSS color names and the hex each stands for */
const NAMED_COLORS = new Map(
  (
    "aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 " +
    "black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 " +
    "cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc " +
    "crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 " +
    "darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 " +
    "darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b " +
    "darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 " +
    "deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 " +
    "forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 " +
    "green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 " +
    "ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd " +
    "lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 " +
    "lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa " +
    "lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 " +
    "lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa " +
    "mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee " +
    "mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa " +
    "mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 " +
    "orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee " +
    "palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 " +
    "purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 " +
    "salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb " +
    "slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c " +
    "teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff " +
    "whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32"
  )
    .split(" ")
    .map((entry) => entry.split(":") as [string, string])
);

/** Stands for an interpolated expression; a literal containing it is not fully hardcoded */
export const HOLE = "\u0001";

export interface Match {
  /** Offset inside the scanned text */
  index: number;
  value: string;
  /** Set when the value refers to a token */
  token?: string;
}

const blank = (text: string, pattern: RegExp) => text.replace(pattern, (match) => " ".repeat(match.length));

/** Where the parenthesis that opens at "from" closes */
function closing(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && !--depth) return i + 1;
  }
  return text.length;
}

/** Finds the hardcoded values and token uses in a style value */
export function scanValue(text: string, category: TokenType, tokens: Token[]): Match[] {
  const matches: Match[] = [];
  let rest = blank(text, /url\((?:"[^"]*"|'[^']*'|[^)]*)\)/gi);
  rest = blank(rest, /"[^"]*"|'[^']*'/g);

  // var() and theme() are references, fallbacks included
  for (let found; (found = /(?<![\w-])(var|theme)\(/.exec(rest)); ) {
    const end = closing(rest, found.index);
    const written = text.slice(found.index, end);
    let token: string | undefined;
    if (found[1] === "var") {
      for (const [variable] of written.matchAll(/--[\w-]+/g)) {
        token ??= tokenForVariable(variable, tokens)?.name;
      }
    } else {
      const path = written.slice(6, -1).replace(/["'\s]/g, "").split("/")[0].split(/[.[\]]+/).filter(Boolean);
      token = reference(["theme", ...path], tokens)?.name;
    }
    if (token) matches.push({ index: found.index, value: written, token });
    rest = rest.slice(0, found.index) + " ".repeat(end - found.index) + rest.slice(end);
  }

  for (const found of rest.matchAll(/(?<![\w-])[$@][A-Za-z][\w-]*/g)) {
    const token = tokenForPreprocessor(found[0], tokens);
    if (token) matches.push({ index: found.index as number, value: found[0], token: token.name });
  }

  if (category === "color") {
    const colors = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)|(?<![\w$@.#-])[a-z]+(?![\w(-]|\.\w)/gi;
    for (const found of rest.matchAll(colors)) {
      const value = found[0];
      const index = found.index as number;
      // Partly computed, such as hsl(var(--x)) or rgba($black, 0.5)
      if (value.includes(HOLE) || /[$@]/.test(value) || value !== text.slice(index, index + value.length)) continue;
      if (/^[a-z]+$/i.test(value) && !NAMED_COLORS.has(value.toLowerCase())) continue;
      matches.push({ index, value });
    }
  } else {
    for (const found of rest.matchAll(/(?<![\w.#\u0001-])-?(\d*\.?\d+)(?:px|rem|em|pt)(?![\w%])/gi)) {
      if (Number(found[1]) !== 0) matches.push({ index: found.index as number, value: found[0] });
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}

function normalize(value: string, category: TokenType): string {
  let result = value.toLowerCase().replace(/\s+/g, "");
  if (category === "color") {
    const hex = NAMED_COLORS.get(result);
    if (hex) return `#${hex}`;
    const short = /^#([0-9a-f]{3,4})$/.exec(result);
    if (short) result = `#${[...short[1]].map((c) => c + c).join("")}`;
  } else if (/^-?\d*\.?\d+$/.test(result)) {
    result = `${Number(result)}px`;
  }
  return result;
}

/** The token that has this value */
export function tokenFor(value: string, category: TokenType, tokens: Token[]): Token | undefined {
  const wanted = normalize(value, category);
  return tokens.find((t) => t.type === category && normalize(t.value, category) === wanted);
}
