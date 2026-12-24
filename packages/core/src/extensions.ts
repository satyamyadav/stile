/** Resolving extensions by built-in name, path or package. */
import { createRequire } from "module";
import * as path from "path";
import { API_VERSION, Loader, PluginFactory, ReporterFactory, Rule } from "@stile/types";

export interface Builtins {
  loaders: Record<string, Loader>;
  rules: Record<string, Rule>;
  plugins: Record<string, PluginFactory>;
  reporters: Record<string, ReporterFactory>;
  presets: Record<string, object>;
}

/** Loads a module as seen from the project, so its own dependencies are found */
export function loadModule(name: string, root: string): any {
  const require_ = createRequire(path.join(root, "stile.config.js"));
  const loaded = require_(name.startsWith(".") ? path.resolve(root, name) : name);
  return loaded?.default ?? loaded;
}

export function resolveExtension<T>(kind: string, name: string, builtins: Record<string, T>, root: string): T {
  if (Object.prototype.hasOwnProperty.call(builtins, name)) return builtins[name];
  try {
    return loadModule(name, root) as T;
  } catch (error) {
    throw new Error(`Failed to load ${kind} "${name}": ${(error as Error).message}`);
  }
}

/** Throws unless the object is built for this API version and has the method */
export function assertContract(kind: string, name: string, value: any, method: string): void {
  if (!value || typeof value[method] !== "function") {
    throw new Error(`${kind} "${name}" does not export a ${kind} with a ${method}() method`);
  }
  if (value.apiVersion !== API_VERSION) {
    throw new Error(`${kind} "${name}" targets apiVersion ${value.apiVersion}; this version supports ${API_VERSION}`);
  }
}
