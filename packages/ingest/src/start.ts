/** Builds and starts the ingester from environment variables. */
import * as path from "path";
import { API_VERSION, Store } from "@stile/types";
import { createIngestServer } from "./index";

type Env = Record<string, string | undefined>;

/** Stores are loaded by name, so the ingester does not depend on any of them */
export async function loadStore(env: Env): Promise<Store> {
  const name = env["STILE_STORE"] || "clickhouse";
  let store: Store & { init?(): Promise<void> };

  if (name === "clickhouse") {
    if (!env["CLICKHOUSE_URL"]) throw new Error("CLICKHOUSE_URL is required for the clickhouse store");
    const packageName = "@stile/store-clickhouse";
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    store = require(packageName).createClickHouseStore({
      url: env["CLICKHOUSE_URL"],
      username: env["CLICKHOUSE_USER"],
      password: env["CLICKHOUSE_PASSWORD"],
    });
  } else {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require(name.startsWith(".") || path.isAbsolute(name) ? path.resolve(name) : name);
    const factory = [loaded, loaded?.default, loaded?.createStore].find((value) => typeof value === "function");
    if (!factory) throw new Error(`STILE_STORE "${name}" does not export a store factory`);
    store = await factory(env);
  }

  if (typeof store?.save !== "function" || store.apiVersion !== API_VERSION) {
    throw new Error(`STILE_STORE "${name}" is not a store for apiVersion ${API_VERSION}`);
  }
  await store.init?.();
  return store;
}

export async function start(env: Env) {
  const tokens = (env["STILE_TOKENS"] ?? "").split(",").map((token) => token.trim()).filter(Boolean);
  if (!tokens.length) throw new Error("STILE_TOKENS is required (comma-separated)");
  const port = Number(env["STILE_PORT"] || 3001);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("STILE_PORT must be a port number");

  const store = await loadStore(env);
  const server = createIngestServer({ store, tokens });
  server.addHook("onClose", async () => store.close?.());
  const address = await server.listen({ port, host: env["STILE_HOST"] || "127.0.0.1" });
  return { server, address };
}
