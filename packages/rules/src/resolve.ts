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

type Alias = NonNullable<DesignSystem["aliases"]>[number];

/** What a specifier leaves for the target; a prefix may be exact, end in "/", or hold one "*" */
function captured(prefix: string, specifier: string): string | undefined {
  const [head, tail] = prefix.split("*");
  if (tail !== undefined) {
    const fits = specifier.length >= head.length + tail.length && specifier.startsWith(head) && specifier.endsWith(tail);
    return fits ? specifier.slice(head.length, specifier.length - tail.length) : undefined;
  }
  if (prefix === "" || prefix.endsWith("/")) {
    return specifier.startsWith(prefix) ? specifier.slice(prefix.length) : undefined;
  }
  return specifier === prefix ? "" : undefined;
}

const specificity = ({ prefix }: Alias) => prefix.split("*")[0].length;

/** Where a specifier may point inside the repository, most likely first */
function bases(from: string, specifier: string, designSystem: DesignSystem): string[] {
  if (/^(\.\.?(\/|$)|\/)/.test(specifier)) return [path.resolve(path.dirname(from), specifier)];
  return (designSystem.aliases ?? [])
    .filter(({ prefix }) => captured(prefix, specifier) !== undefined)
    // The longest prefix wins; between projects of a monorepo, the one nearest the importing file
    .sort((a, b) => specificity(b) - specificity(a) || shared(b.target, from) - shared(a.target, from))
    .map(({ prefix, target }) => {
      const rest = captured(prefix, specifier) as string;
      return target.includes("*") ? path.normalize(target.split("*").join(rest)) : path.join(target, rest);
    });
}

/** True if an alias or package name maps the specifier into a folder of the repository */
export function isLocalImport(specifier: string, designSystem: DesignSystem): boolean {
  return (designSystem.aliases ?? []).some(({ prefix, target }) => {
    // A bare "baseUrl" or "*" matches every package name, so it says nothing
    if (specificity({ prefix, target }) === 0 || captured(prefix, specifier) === undefined) return false;
    const fixed = target.includes("*") ? path.dirname(target.split("*")[0] + "_") : target;
    return !fixed.split(path.sep).includes("node_modules") && fs.existsSync(fixed);
  });
}

const resolved = new WeakMap<DesignSystem, Map<string, string | undefined>>();

/** The local file an import names; "ds" if it points into a design system path */
export function resolveImport(from: string, specifier: string, designSystem: DesignSystem): string | undefined {
  let known = resolved.get(designSystem);
  if (!known) resolved.set(designSystem, (known = new Map()));
  // The same for every file of a folder, and asked once per component tag
  const key = `${path.dirname(from)}\n${specifier}`;
  if (!known.has(key)) known.set(key, find(from, specifier, designSystem));
  return known.get(key);
}

function find(from: string, specifier: string, designSystem: DesignSystem): string | undefined {
  for (const base of bases(from, specifier, designSystem)) {
    const file = toFile(base);
    if (file) return file;
    // Such as a component kept in a file type that is not listed above
    if (isInside(base, designSystem) && fs.existsSync(path.dirname(base))) return base;
  }
  return undefined;
}
