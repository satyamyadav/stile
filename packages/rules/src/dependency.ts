import * as fs from "fs";
import * as path from "path";
import { Rule } from "@stile/types";
import { fromPackage } from "./ast";
import { isObject, isText } from "./options";

export interface DependencyOptions {
  track: string[];
}

/** The shape of "manifest" loader data that this rule reads */
interface Manifest {
  dependencies: Array<{ name: string; field: string; declared: string; installed?: string }>;
}

/** A git or tarball URL may carry a user name or token, which must not be reported */
const withoutCredentials = (spec: string) => spec.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s]*@/gi, "$1");

function read(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
  } catch {
    return undefined;
  }
}

/** The "workspaces" field of package.json: a list, or an object with "packages" */
function packageWorkspaces(root: string): unknown[] {
  try {
    const { workspaces } = JSON.parse(read(path.join(root, "package.json")) ?? "{}");
    const list = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
    return Array.isArray(list) ? list : [];
  } catch {
    // The manifest loader reports a package.json that cannot be parsed
    return [];
  }
}

/** The "packages" list of pnpm-workspace.yaml, as a block or an inline list */
function pnpmWorkspaces(root: string): string[] {
  const lines = (read(path.join(root, "pnpm-workspace.yaml")) ?? "").split(/\r?\n/).map((line) => line.replace(/(^|\s)#.*$/, ""));
  const start = lines.findIndex((line) => /^packages\s*:/.test(line));
  if (start === -1) return [];
  const unquote = (text: string) => text.trim().replace(/^(["'])(.*)\1$/, "$2");
  const inline = /\[(.*)\]/.exec(lines[start]);
  if (inline) return inline[1].split(",").map(unquote).filter(Boolean);

  const list: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (item) list.push(unquote(item[1]));
    else if (/^\S/.test(line)) break;
  }
  return list;
}

/** The root package.json and one glob per workspace entry, within the project only */
function manifests(root: string): string[] {
  const globs = ["package.json"];
  for (const entry of [...packageWorkspaces(root), ...pnpmWorkspaces(root)]) {
    if (!isText(entry)) continue;
    const not = entry.startsWith("!") ? "!" : "";
    const folder = entry.slice(not.length).replace(/^\.\//, "").replace(/\/+$/, "");
    if (!folder || folder.startsWith("/") || folder.split("/").includes("..")) continue;
    globs.push(`${not}${folder}/package.json`);
  }
  return globs;
}

export const dependency: Rule<DependencyOptions> = {
  name: "dependency",
  apiVersion: 1,
  accepts: ["manifest"],
  checks: false,
  files: manifests,
  validate(options) {
    const track: unknown = isObject(options) ? options["track"] : undefined;
    return Array.isArray(track) && track.every(isText) ? [] : [`"track" must be a list of package names`];
  },
  run({ input, fact, designSystem }, { track }) {
    // Design system versions are tracked without being listed; an entry may be a scope or a subpath
    const systems = (name: string) => designSystem.packages.some((p) => fromPackage(name, p) || fromPackage(p, name));
    const reported = new Set<string>();
    for (const entry of (input.data as Manifest).dependencies) {
      // A package listed in two fields is still one dependency
      if (!(track.includes(entry.name) || systems(entry.name)) || reported.has(entry.name)) continue;
      reported.add(entry.name);
      const declared = withoutCredentials(entry.declared);
      fact({
        kind: "dependency",
        name: entry.name,
        value: entry.installed ?? declared,
        data: { field: entry.field, declared },
      });
    }
  },
};
