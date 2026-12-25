/** A client library the project installs itself, so that others don't carry it */
import { createRequire } from "module";
import * as path from "path";

export function peer(reporter: string, name: string, root: string): any {
  try {
    return createRequire(path.join(root, "package.json"))(name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
    throw new Error(`${reporter} reporter: install its client in the project: npm i -D ${name}`);
  }
}
