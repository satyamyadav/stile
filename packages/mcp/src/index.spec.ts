import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Query, QueryResult } from "@stile/types";
import { createMcpServer } from "./index";
import { openStore } from "./store";

let queries: Query[];
let failure: Error | undefined;
let client: Client;

beforeEach(async () => {
  queries = [];
  failure = undefined;
  const server = createMcpServer({
    query: async (query): Promise<QueryResult> => {
      if (failure) throw failure;
      queries.push(query);
      return { type: "facts", facts: [{ project: "web", name: "react", value: "18.2.0", count: 1 }] };
    },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});

afterEach(() => client.close());

it("lists five read-only tools", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name)).toEqual([
    "latest_scores",
    "score_trend",
    "findings",
    "component_usage",
    "dependency_versions",
  ]);
  expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
});

it.each([
  ["latest_scores", {}, { type: "latest" }],
  ["score_trend", { project: "web", days: 7 }, { type: "trend", project: "web", days: 7 }],
  ["findings", { rule: "tokens", limit: 5 }, { type: "findings", rule: "tokens", limit: 5 }],
  ["component_usage", {}, { type: "facts", kind: "component" }],
  ["dependency_versions", { project: "web" }, { type: "facts", kind: "dependency", project: "web", limit: Number.MAX_SAFE_INTEGER }],
])("%s runs its query", async (name, args, query) => {
  const result = await client.callTool({ name, arguments: args });
  expect(queries).toEqual([query]);
  expect(JSON.parse((result.content as Array<{ text: string }>)[0]!.text).facts[0].value).toBe("18.2.0");
});

it("rejects bad arguments without querying", async () => {
  const result = await client.callTool({ name: "findings", arguments: { limit: -1 } }).catch(() => ({ isError: true }));
  expect(result.isError).toBe(true);
  expect(queries).toEqual([]);
});

it("returns a store failure as a tool error", async () => {
  failure = new Error("unreachable");
  const result = await client.callTool({ name: "latest_scores", arguments: {} });
  expect(result).toMatchObject({ isError: true, content: [{ text: "Query failed: unreachable" }] });
});

it("does not create a missing database", async () => {
  await expect(openStore({ STILE_DB: "/nonexistent/stile.db" })).rejects.toThrow(/No database/);
});

describe("STILE_STORE", () => {
  let folder: string;
  const moduleWith = (code: string) => {
    const file = path.join(folder, "store.js");
    fs.writeFileSync(file, code);
    return file;
  };

  beforeEach(() => {
    jest.resetModules();
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "stile-store-"));
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  it("loads a store from a module, before any other setting", async () => {
    const file = moduleWith(
      `module.exports = async (env) => ({ name: env.NAME, apiVersion: 1, query: async () => ({}) });`
    );
    await expect(openStore({ STILE_STORE: file, STILE_DB: "/nonexistent", NAME: "mine" })).resolves.toMatchObject({
      name: "mine",
    });
  });

  it("rejects a module that is not a store", async () => {
    const file = moduleWith(`module.exports = () => ({ name: "x", apiVersion: 1 });`);
    await expect(openStore({ STILE_STORE: file })).rejects.toThrow(/not a store/);
  });

  it("needs a URL for ClickHouse", async () => {
    await expect(openStore({ STILE_STORE: "clickhouse" })).rejects.toThrow(/CLICKHOUSE_URL/);
  });
});
