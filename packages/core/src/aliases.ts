/** Import aliases from the "paths" of tsconfig.json and jsconfig.json */
import * as fs from "fs";
import * as path from "path";
import { DesignSystem } from "@stile/types";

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
    const wildcard = key.endsWith("*");
    const prefix = wildcard ? key.slice(0, -1) : key;
    // Only "name/*", "*" and exact names are supported
    if (prefix.includes("*") || (wildcard && prefix !== "" && !prefix.endsWith("/"))) return [];
    return (Array.isArray(targets) ? targets : [])
      .filter((target): target is string => typeof target === "string" && target.endsWith("*") === wildcard)
      .map((target) => ({ prefix, target: path.resolve(from, wildcard ? target.slice(0, -1) : target) }));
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
