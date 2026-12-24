/**
 * Reads .css, .scss, .sass and .less files into their declarations. This is not a full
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
  /** Per open block, the prefix of SCSS nested properties: "font-" inside font: { } */
  const namespaces: string[] = [];
  const nests = /\.scss$/i.test(file.path);

  /** The prefix a block gives its declarations, when its head is a property and not a selector */
  const namespace = (end: number): string => {
    const head = clean.slice(start, end).join("");
    const found = /^\s*([a-z][a-z-]*):(?:\s*$|\s+\S)/.exec(head);
    if (!nests || !found) return "";
    // "font: bold {" sets font and nests under it; other words before ":" are selectors
    if (head.slice(head.indexOf(":") + 1).trim()) {
      if (!/^(font|margin|padding|border(-\w+)*|background|text-decoration)$/.test(found[1])) return "";
      declare(end);
    }
    return `${namespaces[namespaces.length - 1] ?? ""}${found[1]}-`;
  };

  const declare = (end: number) => {
    const statement = clean.slice(start, end).join("");
    const found = DECLARATION.exec(statement);
    if (!found) return;
    const [, space, property, separator, value] = found;
    const prefix = /^[a-z]/i.test(property) ? (namespaces[namespaces.length - 1] ?? "") : "";
    declarations.push({ property: `${prefix}${property}`, value, offset: start + space.length + property.length + separator.length });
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
      namespaces.push(namespace(i));
      parens = 0;
      start = i + 1;
    } else if (c === "}") {
      if (--blocks < 0) fail(i, 'Unexpected "}"');
      declare(i);
      namespaces.pop();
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

/** The end of the line's content, before a trailing comment */
function commentAt(line: string): number {
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"' || c === "'") {
      for (i++; i < line.length && line[i] !== c; i++) if (line[i] === "\\") i++;
    } else if (c === "(") {
      // An unquoted URL may hold "//"
      const close = /url$/i.test(line.slice(0, i)) ? line.indexOf(")", i) : -1;
      if (close >= 0) i = close;
    } else if (c === "/" && (line[i + 1] === "/" || line[i + 1] === "*")) return i;
  }
  return line.length;
}

/**
 * The indented syntax: one declaration per line, "property: value", with nesting
 * by indentation. A line that is not of that form is a selector or a directive.
 */
function parseIndented(content: string): Declaration[] {
  const declarations: Declaration[] = [];
  /** Open nested properties, by the indentation of their head */
  const namespaces: Array<{ indent: number; prefix: string }> = [];
  /** Lines indented further than this belong to a comment */
  let comment: number | undefined;
  let offset = 0;
  for (const line of content.split("\n")) {
    const at = offset;
    offset += line.length + 1;
    const text = line.replace(/\/\*.*?\*\//g, (m) => " ".repeat(m.length)).replace(/\r$/, "");
    if (!text.trim()) continue;
    const indent = text.length - text.trimStart().length;
    if (comment !== undefined && indent > comment) continue;
    comment = /^\s*\/[/*]/.test(text) ? indent : undefined;
    if (comment !== undefined) continue;
    while (namespaces.length && namespaces[namespaces.length - 1].indent >= indent) namespaces.pop();

    const code = text.slice(0, commentAt(text));
    const found = /^(\s*)(@apply(?=\s)|(?:--|[$@]|-)?[A-Za-z_][\w-]*(?=:(?:\s|$)))(:?)(.*)$/.exec(code);
    if (!found) continue;
    const [, space, property, separator, value] = found;
    const prefix = /^[a-z]/i.test(property) ? (namespaces[namespaces.length - 1]?.prefix ?? "") : "";
    if (separator && !value.trim()) namespaces.push({ indent, prefix: `${prefix}${property}-` });
    else {
      declarations.push({ property: `${prefix}${property}`, value, offset: at + space.length + property.length + separator.length });
    }
  }
  return declarations;
}

export const cssLoader: Loader<Stylesheet> = {
  name: "css",
  apiVersion: 1,
  load(file: SourceFile) {
    const declarations = /\.sass$/i.test(file.path) ? parseIndented(file.content) : parse(file);
    return { kind: "css", data: { declarations } };
  },
};
