import * as fs from "fs";
import * as path from "path";
import { Loader, SourceFile } from "@stile/types";

export interface ManifestDependency {
  name: string;
  /** The manifest field that declares it, such as "devDependencies" */
  field: string;
  declared: string;
  /** Version found in node_modules */
  installed?: string;
}

export interface Manifest {
  dependencies: ManifestDependency[];
}

const FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const PACKAGE_NAME = /^(@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*$/;

function parseError(file: string, reason: string): Error {
  const error = new Error(`${file}: ${reason}`);
  error.name = "ParseError";
  return error;
}

/** Follows Node's lookup: the nearest node_modules holding the package wins */
function installedVersion(from: string, name: string): string | undefined {
  if (!PACKAGE_NAME.test(name)) return undefined;
  for (let dir = from; ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "node_modules", name, "package.json");
    if (fs.existsSync(manifest)) {
      try {
        const { version } = JSON.parse(fs.readFileSync(manifest, "utf-8"));
        return typeof version === "string" ? version : undefined;
      } catch {
        // A broken installed package is not an error in the scanned project
        return undefined;
      }
    }
    if (path.dirname(dir) === dir) return undefined;
  }
}

export const manifestLoader: Loader<Manifest> = {
  name: "manifest",
  apiVersion: 1,
  load(file: SourceFile) {
    let json: unknown;
    try {
      json = JSON.parse(file.content.replace(/^\uFEFF/, ""));
    } catch (error) {
      throw parseError(file.path, (error as Error).message);
    }
    if (typeof json !== "object" || json === null || Array.isArray(json)) {
      throw parseError(file.path, "A package manifest must be a JSON object");
    }

    const from = path.dirname(file.absolutePath);
    const dependencies: ManifestDependency[] = [];
    for (const field of FIELDS) {
      const entries = (json as Record<string, unknown>)[field];
      if (typeof entries !== "object" || entries === null) continue;
      for (const [name, declared] of Object.entries(entries)) {
        if (typeof declared !== "string") continue;
        const installed = installedVersion(from, name);
        dependencies.push({ name, field, declared, ...(installed === undefined ? {} : { installed }) });
      }
    }
    return { kind: "manifest", data: { dependencies } };
  },
};
