/**
 * Import aliases from the "paths" of tsconfig.json and jsconfig.json, and from the
 * manifests of the repository's own packages.
 *
 * A prefix ending in "/" (or empty) matches what follows it; one with a "*" is a
 * pattern whose match replaces the "*" of the target; any other is an exact name.
 */
import * as fs from "fs";
import * as path from "path";
import { DesignSystem } from "@stile/types";
import { readManifest, workspacePackages, WorkspacePackage, workspaceRoot } from "./workspaces";

type Alias = NonNullable<DesignSystem["aliases"]>[number];

interface Settings {
  /** Folder that "paths" targets are relative to, if "baseUrl" sets one */
  baseUrl?: string;
  paths?: Record<string, unknown>;
  /** Folder of the file that declares "paths" */
  pathsFolder?: string;
}

const STRING = /("(?:\\.|[^"\\])*")/.source;

/** tsconfig files may hold comments and trailing commas */
function readJsonc(file: string): any {
  try {
    const text = fs
      .readFileSync(file, "utf-8")
      .replace(/^\uFEFF/, "")
      .replace(new RegExp(`${STRING}|//.*|/\\*[\\s\\S]*?\\*/`, "g"), (_, string) => string ?? "")
      .replace(new RegExp(`${STRING}|,(?=\\s*[}\\]])`, "g"), (_, string) => string ?? "");
    return JSON.parse(text);
  } catch {
    // Aliases only refine the results, so a broken file does not fail the scan
    return undefined;
  }
}

/** The file named by "extends": a relative path, or a module found in node_modules */
function extendedFile(from: string, name: string): string | undefined {
  const folders: string[] = [];
  if (name.startsWith(".") || path.isAbsolute(name)) folders.push(path.resolve(from, name));
  else {
    for (let dir = from; ; dir = path.dirname(dir)) {
      folders.push(path.join(dir, "node_modules", name));
      if (path.dirname(dir) === dir) break;
    }
  }
  return folders
    .flatMap((base) => [base, `${base}.json`, path.join(base, "tsconfig.json")])
    .find((file) => fs.existsSync(file) && fs.statSync(file).isFile());
}

/** Settings of one file over those it extends */
function settings(file: string, seen: string[] = []): Settings {
  const json = readJsonc(file);
  if (!json || seen.includes(file)) return {};
  const folder = path.dirname(file);
  let result: Settings = {};
  for (const name of [json.extends ?? []].flat()) {
    const base = typeof name === "string" ? extendedFile(folder, name) : undefined;
    if (base) result = { ...result, ...settings(base, [...seen, file]) };
  }
  const { baseUrl, paths } = json.compilerOptions ?? {};
  if (typeof baseUrl === "string") result.baseUrl = path.resolve(folder, baseUrl);
  if (typeof paths === "object" && paths) Object.assign(result, { paths, pathsFolder: folder });
  return result;
}

function aliasesOf({ baseUrl, paths = {}, pathsFolder }: Settings): Alias[] {
  const from = baseUrl ?? (pathsFolder as string);
  // "baseUrl" lets an import name a local file as "src/..."; it only applies where such a file exists
  const bare: Alias[] = baseUrl === undefined ? [] : [{ prefix: "", target: baseUrl }];
  const mapped = Object.entries(paths).flatMap(([key, targets]) => {
    const stars = key.split("*").length - 1;
    if (stars > 1) return [];
    // "name/*" and "*" are written as a plain prefix; other wildcards stay patterns
    const plain = stars === 1 && /(^|\/)\*$/.test(key);
    return (Array.isArray(targets) ? targets : [])
      .filter((target): target is string => typeof target === "string" && target.split("*").length - 1 === stars)
      .map((target) =>
        plain && target.endsWith("*")
          ? { prefix: key.slice(0, -1), target: path.resolve(from, target.slice(0, -1)) }
          : { prefix: key, target: path.resolve(from, target) }
      );
  });
  return [...mapped, ...bare];
}

/** Reads the tsconfig.json, or else jsconfig.json, of each folder */
export function readAliases(folders: string[]): Alias[] {
  const found = new Map<string, Alias>();
  for (const folder of folders) {
    const file = ["tsconfig.json", "jsconfig.json"].map((name) => path.join(folder, name)).find((f) => fs.existsSync(f));
    if (!file) continue;
    let aliases = aliasesOf(settings(file));
    // Vite projects keep "paths" in a referenced file such as tsconfig.app.json
    if (!aliases.some((alias) => alias.prefix)) {
      aliases = aliases.concat([readJsonc(file)?.references ?? []].flat().flatMap((reference) => {
        const target = typeof reference?.path === "string" ? extendedFile(folder, `./${reference.path}`) : undefined;
        return target ? aliasesOf(settings(target)) : [];
      }));
    }
    for (const alias of aliases) found.set(`${alias.prefix}\0${alias.target}`, alias);
  }
  return [...found.values()];
}

/** Every file an "exports" or "imports" value names, sources before other conditions */
function leaves(value: unknown, source = false): Array<{ target: string; source: boolean }> {
  if (typeof value === "string") return [{ target: value, source }];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value)
    .flatMap(([condition, next]) => leaves(next, source || condition.includes("source")))
    .sort((a, b) => Number(b.source) - Number(a.source));
}

const BUILT = /(^|\/)(dist|build|out|lib\/(cjs|esm))\//;

/** A manifest may only name files inside its own package */
const isOwnFile = (target: string) => !path.isAbsolute(target) && !target.split(/[\\/]/).includes("..");

/**
 * How a package's own name and "#" imports lead to its files. Build output comes
 * last, since a design system path names sources.
 */
function manifestAliases({ folder, manifest }: WorkspacePackage): Alias[] {
  const sources: Alias[] = [];
  const built: Alias[] = [];
  const add = (prefix: string, target: string) => {
    if (!isOwnFile(target) || prefix.split("*").length > 2) return;
    (BUILT.test(target) ? built : sources).push({ prefix, target: path.resolve(folder, target) });
  };
  const map = (key: string, value: unknown) => {
    for (const { target } of leaves(value)) if (target.startsWith("./")) add(key, target);
  };

  for (const [key, value] of Object.entries(manifest["imports"] ?? {})) if (key.startsWith("#")) map(key, value);

  const name = manifest["name"];
  if (typeof name === "string" && name && !name.includes("*")) {
    const exports = manifest["exports"];
    const subpaths =
      exports && typeof exports === "object" && !Array.isArray(exports) && Object.keys(exports).every((k) => k.startsWith("."));
    for (const [key, value] of subpaths ? Object.entries(exports) : [[".", exports]]) {
      map(key === "." ? name : name + key.slice(1), value);
    }
    for (const field of ["source", "module", "main", "types"]) {
      if (typeof manifest[field] === "string") add(name, manifest[field]);
    }
    // Packages without "exports" are imported by path, and builds are often absent
    for (const sub of [".", "src"]) {
      add(name, sub);
      add(`${name}/`, sub);
    }
  }
  return [...sources, ...built];
}

/** The workspace packages of the repository, and any package among the scanned folders */
export function readPackageAliases(root: string, folders: string[]): Alias[] {
  const packages = new Map(workspacePackages(workspaceRoot(root)).map((found) => [found.folder, found]));
  for (const folder of folders) {
    const manifest = packages.has(folder) ? undefined : readManifest(folder);
    if (manifest) packages.set(folder, { folder, manifest });
  }
  const found = new Map<string, Alias>();
  for (const alias of [...packages.values()].flatMap(manifestAliases)) found.set(`${alias.prefix}\0${alias.target}`, alias);
  return [...found.values()];
}
