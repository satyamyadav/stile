import { Rule } from "@stile/types";
import { isObject, isText } from "./options";

export interface DependencyOptions {
  track: string[];
}

/** The shape of "manifest" loader data that this rule reads */
interface Manifest {
  dependencies: Array<{ name: string; field: string; declared: string; installed?: string }>;
}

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
      fact({
        kind: "dependency",
        name: entry.name,
        value: entry.installed ?? entry.declared,
        data: { field: entry.field, declared: entry.declared },
      });
    }
  },
};
