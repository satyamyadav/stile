/** Chooses the store from the environment. Loaded only when chosen. */
import { existsSync } from "fs";
import * as path from "path";
import { API_VERSION, Store } from "@stile/types";
import { projectScoring } from "./scoring";

export const DEFAULT_DB = ".stile/stile.db";

type Env = Record<string, string | undefined>;

function clickHouse(env: Env): Store {
  if (!env["CLICKHOUSE_URL"]) throw new Error("CLICKHOUSE_URL is required for the clickhouse store");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("@stile/store-clickhouse").createClickHouseStore({
    url: env["CLICKHOUSE_URL"],
    username: env["CLICKHOUSE_USER"],
    password: env["CLICKHOUSE_PASSWORD"],
    scoring: projectScoring(env),
  });
}

/** A module that exports a store factory, as the ingester takes it */
async function custom(name: string, env: Env): Promise<Store> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loaded = require(name.startsWith(".") || path.isAbsolute(name) ? path.resolve(name) : name);
  const factory = [loaded, loaded?.default, loaded?.createStore].find((value) => typeof value === "function");
  if (!factory) throw new Error(`STILE_STORE "${name}" does not export a store factory`);

  const store: Store & { init?(): Promise<void> } = await factory(env);
  if (typeof store?.query !== "function" || store.apiVersion !== API_VERSION) {
    throw new Error(`STILE_STORE "${name}" is not a store for apiVersion ${API_VERSION}`);
  }
  await store.init?.();
  return store;
}

export async function openStore(env: Env): Promise<Store> {
  const name = env["STILE_STORE"];
  if (name === "clickhouse") return clickHouse(env);
  if (name) return custom(name, env);
  if (!env["STILE_DB"] && env["CLICKHOUSE_URL"]) return clickHouse(env);

  const file = path.resolve(env["STILE_DB"] || DEFAULT_DB);
  // A read-only server must not create an empty database
  if (!existsSync(file)) throw new Error(`No database at ${file}; run a scan first or set STILE_DB`);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("@stile/store-local").createLocalStore(file, { scoring: projectScoring(env) });
}
