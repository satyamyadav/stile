/**
 * Reads .css, .scss and .less files into their declarations. This is not a full
 * parser: it only needs to tell declarations from selectors, at-rules and comments.
 */
import { Loader, SourceFile } from "@stile/types";

export interface Declaration {
  /** As written, for example "margin-left", "--brand", "$gap", "@gap" or "@apply" */
  property: string;
  /** The value with comments replaced by spaces, so offsets still line up */
  value: string;
  /** Where the value starts in the file */
  offset: number;
}

export interface Stylesheet {
  declarations: Declaration[];
}

const DECLARATION = /^(\s*)(@apply(?=\s)|(?:--|[$@]|-)?[A-Za-z_][\w-]*(?=\s*:))(\s*:?)([\s\S]*)$/;

function parse(file: SourceFile): Declaration[] {
  const { content } = file;
  const lineComments = /\.(scss|less)$/i.test(file.path);
  const clean = content.split("");
  const declarations: Declaration[] = [];
  const fail = (offset: number, reason: string): never => {
    const line = content.slice(0, offset).split("\n").length;
    const error = new Error(`${file.path}:${line} ${reason}`);
    error.name = "ParseError";
    throw error;
  };
  const erase = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (clean[i] !== "\n") clean[i] = " ";
  };

  let start = 0;
  let parens = 0;
  let blocks = 0;
  /** Braces opened by #{...} and @{...}, which are part of the text */
  let interpolations = 0;

  const declare = (end: number) => {
    const statement = clean.slice(start, end).join("");
    const found = DECLARATION.exec(statement);
    if (!found) return;
    const [, space, property, separator, value] = found;
    declarations.push({ property, value, offset: start + space.length + property.length + separator.length });
  };

  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    const next = content[i + 1];
    if (c === "/" && next === "*") {
      const end = content.indexOf("*/", i + 2);
      if (end < 0) fail(i, "Unterminated comment");
      erase(i, end + 2);
      i = end + 1;
    } else if (lineComments && c === "/" && next === "/") {
      const newline = content.indexOf("\n", i);
      const end = newline < 0 ? content.length : newline;
      erase(i, end);
      i = end - 1;
    } else if (c === '"' || c === "'") {
      for (i++; i < content.length && content[i] !== c && content[i] !== "\n"; i++) if (content[i] === "\\") i++;
    } else if (c === "\\") {
      i++;
    } else if (c === "(") {
      // An unquoted URL may hold "//" and ";"
      const url = /url$/i.test(content.slice(Math.max(0, i - 3), i)) && /^\s*[^"'\s)]/.test(content.slice(i + 1, i + 40));
      const end = url ? content.indexOf(")", i) : -1;
      if (end >= 0) i = end;
      else parens++;
    } else if (c === ")") {
      parens = Math.max(0, parens - 1);
    } else if (c === "{" && (content[i - 1] === "#" || content[i - 1] === "@")) {
      interpolations++;
    } else if (c === "}" && interpolations) {
      interpolations--;
    } else if (c === "{") {
      blocks++;
      parens = 0;
      start = i + 1;
    } else if (c === "}") {
      if (--blocks < 0) fail(i, 'Unexpected "}"');
      declare(i);
      parens = 0;
      start = i + 1;
    } else if (c === ";" && !parens) {
      declare(i);
      start = i + 1;
    }
  }
  if (blocks) fail(content.length, 'Missing "}"');
  declare(content.length);
  return declarations;
}

export const cssLoader: Loader<Stylesheet> = {
  name: "css",
  apiVersion: 1,
  load(file: SourceFile) {
    return { kind: "css", data: { declarations: parse(file) } };
  },
};
