import { Rule } from "@stile/types";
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

export const dependency: Rule<DependencyOptions> = {
  name: "dependency",
  apiVersion: 1,
  accepts: ["manifest"],
  checks: false,
  files: ["package.json"],
  validate(options) {
    const track: unknown = isObject(options) ? options["track"] : undefined;
    return Array.isArray(track) && track.every(isText) ? [] : [`"track" must be a list of package names`];
  },
  run({ input, fact }, { track }) {
    const reported = new Set<string>();
    for (const entry of (input.data as Manifest).dependencies) {
      // A package listed in two fields is still one dependency
      if (!track.includes(entry.name) || reported.has(entry.name)) continue;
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
