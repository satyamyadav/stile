/** Chooses the store from the environment. Loaded by name, so only the one used is needed. */
import { existsSync } from "fs";
import * as path from "path";
import { Store } from "@stile/types";

export const DEFAULT_DB = ".stile/stile.db";

export function openStore(env: Record<string, string | undefined>): Store {
  if (!env["STILE_DB"] && env["CLICKHOUSE_URL"]) {
    const clickhouse = "@stile/store-clickhouse";
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(clickhouse).createClickHouseStore({
      url: env["CLICKHOUSE_URL"],
      username: env["CLICKHOUSE_USER"],
      password: env["CLICKHOUSE_PASSWORD"],
    });
  }
  const file = path.resolve(env["STILE_DB"] || DEFAULT_DB);
  // A read-only server must not create an empty database
  if (!existsSync(file)) throw new Error(`No database at ${file}; run a scan first or set STILE_DB`);
  const local = "@stile/store-local";
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(local).createLocalStore(file);
}
