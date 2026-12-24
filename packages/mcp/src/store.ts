/** Chooses the store from the environment. Loaded only when chosen. */
import { existsSync } from "fs";
import * as path from "path";
import { Store } from "@stile/types";

export const DEFAULT_DB = ".stile/stile.db";

export function openStore(env: Record<string, string | undefined>): Store {
  if (!env["STILE_DB"] && env["CLICKHOUSE_URL"]) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("@stile/store-clickhouse").createClickHouseStore({
      url: env["CLICKHOUSE_URL"],
      username: env["CLICKHOUSE_USER"],
      password: env["CLICKHOUSE_PASSWORD"],
    });
  }
  const file = path.resolve(env["STILE_DB"] || DEFAULT_DB);
  // A read-only server must not create an empty database
  if (!existsSync(file)) throw new Error(`No database at ${file}; run a scan first or set STILE_DB`);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("@stile/store-local").createLocalStore(file);
}
