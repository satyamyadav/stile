import { workspaceEntries } from "@stile/core";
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

/** The root package.json and one glob per workspace entry, within the project only */
function manifests(root: string): string[] {
  const globs = ["package.json"];
  for (const entry of workspaceEntries(root)) {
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
