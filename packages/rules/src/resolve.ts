/** Finds the file that an import names, for design systems and aliases inside the repository */
import * as fs from "fs";
import * as path from "path";
import { DesignSystem } from "@stile/types";

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs"];

/** True for a design system path and everything inside it */
export function isInside(file: string, designSystem: DesignSystem): boolean {
  return (designSystem.paths ?? []).some((root) => file === root || file.startsWith(root + path.sep));
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** A file as written, without its extension, as a folder with an index, or with ".js" for ".ts" */
function toFile(base: string): string | undefined {
  const source = base.replace(/\.[mc]?jsx?$/, "");
  const candidates = [
    base,
    ...EXTENSIONS.map((extension) => base + extension),
    ...(source === base ? [] : [`${source}.ts`, `${source}.tsx`]),
    ...EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ];
  return candidates.find(isFile);
}

/** How many leading folders two paths share */
function shared(a: string, b: string): number {
  const left = a.split(path.sep);
  const right = b.split(path.sep);
  let count = 0;
  while (count < left.length && left[count] === right[count]) count++;
  return count;
}

/** Where a specifier may point inside the repository, most likely first */
function bases(from: string, specifier: string, designSystem: DesignSystem): string[] {
  if (/^(\.\.?(\/|$)|\/)/.test(specifier)) return [path.resolve(path.dirname(from), specifier)];
  return (designSystem.aliases ?? [])
    .filter(({ prefix }) =>
      prefix === "" || prefix.endsWith("/") ? specifier.startsWith(prefix) : specifier === prefix
    )
    // The longest prefix wins; between projects of a monorepo, the one nearest the importing file
    .sort((a, b) => b.prefix.length - a.prefix.length || shared(b.target, from) - shared(a.target, from))
    .map(({ prefix, target }) => path.join(target, specifier.slice(prefix.length)));
}

/** The local file an import names; "ds" if it points into a design system path */
export function resolveImport(from: string, specifier: string, designSystem: DesignSystem): string | undefined {
  for (const base of bases(from, specifier, designSystem)) {
    const file = toFile(base);
    if (file) return file;
    // Such as a component kept in a file type that is not listed above
    if (isInside(base, designSystem) && fs.existsSync(path.dirname(base))) return base;
  }
  return undefined;
}
