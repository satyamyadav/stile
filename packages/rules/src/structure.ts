import { Rule, Severity } from "@stile/types";
import { globToRegExp } from "./glob";
import { entryProblems, isObject, isText } from "./options";

export interface StructureEntry {
  id: string;
  severity?: Severity;
  message?: string;
  /** Glob of the files this applies to, relative to the root */
  files: string;
  /** Glob of a folder the files must be in, at any depth below it */
  mustBeIn?: string;
  /** Regular expression for the file name without its last extension */
  name?: string;
}

export interface StructureOptions {
  rules?: StructureEntry[];
  severity?: Severity;
}

function isInside(file: string, folder: string): boolean {
  const allowed = globToRegExp(folder.replace(/^\.\//, "").replace(/\/(\*\*)?$/, ""));
  const parts = file.split("/").slice(0, -1);
  return parts.some((_, i) => allowed.test(parts.slice(0, i + 1).join("/")));
}

export const structure: Rule<StructureOptions> = {
  name: "structure",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  validate(options) {
    const rules: unknown = isObject(options) ? options.rules ?? [] : undefined;
    if (!Array.isArray(rules)) return [`"rules" must be a list`];
    return rules.flatMap((entry: unknown, index) => {
      const at = `rules[${index}]`;
      const problems = entryProblems(entry, index, "rules", ["files", "mustBeIn", "name"]);
      if (!isObject(entry)) return problems;
      if (!isText(entry["files"])) problems.push(`${at} needs a "files" glob`);
      if (entry["mustBeIn"] === undefined && entry["name"] === undefined) problems.push(`${at} needs "mustBeIn" or "name"`);
      if (entry["mustBeIn"] !== undefined && !isText(entry["mustBeIn"])) problems.push(`${at}.mustBeIn must be a glob`);
      if (entry["name"] !== undefined) {
        try {
          if (!isText(entry["name"])) throw new Error();
          new RegExp(entry["name"]);
        } catch {
          problems.push(`${at}.name must be a regular expression`);
        }
      }
      return problems;
    });
  },
  run({ file, report }, options) {
    const base = file.path.slice(file.path.lastIndexOf("/") + 1);
    const stem = base.replace(/(?!^)\.[^.]*$/, "");
    for (const entry of options.rules ?? []) {
      if (!globToRegExp(entry.files).test(file.path)) continue;
      const found = (message: string) =>
        report({ message: entry.message ?? message, severity: entry.severity, data: { id: entry.id } });
      if (entry.mustBeIn && !isInside(file.path, entry.mustBeIn)) found(`File must be in ${entry.mustBeIn}`);
      if (entry.name && !new RegExp(entry.name).test(stem)) found(`File name "${stem}" must match ${entry.name}`);
    }
  },
};
