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

const NAMED_COLORS = new Set(
  ("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue " +
    "chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey " +
    "darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray " +
    "darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen " +
    "fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen " +
    "lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime " +
    "limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue " +
    "mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive " +
    "olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum " +
    "powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver " +
    "skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white " +
    "whitesmoke yellow yellowgreen").split(" ")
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
