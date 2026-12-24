import { gzipSync } from "zlib";
import { computeScores, emptyCounts, Report, Store } from "@stile/types";
import { createIngestServer } from "./index";
import { loadStore, start } from "./start";

const counts = emptyCounts();
const report: Report = {
  schemaVersion: 1,
  scan: { scanId: "s1", project: "web", timestamp: "2026-12-01T10:00:00.000Z", toolVersion: "1", scoringVersion: "a" },
  findings: [],
  facts: [],
  counts,
  scores: computeScores(counts),
  errors: [],
};

let saved: Report[];
let failure: Error | undefined;
const store: Store = {
  name: "fake",
  apiVersion: 1,
  save: async (r) => {
    if (failure) throw failure;
    saved.push(r);
  },
  query: async () => ({ type: "facts", facts: [] }),
};

beforeEach(() => {
  saved = [];
  failure = undefined;
});

const post = (payload: string | Buffer, headers: Record<string, string> = {}, bodyLimit?: number) =>
  createIngestServer({ store, tokens: ["first", "second"], bodyLimit }).inject({
    method: "POST",
    url: "/reports",
    headers: { "content-type": "application/json", authorization: "Bearer second", ...headers },
    payload,
  });
const json = JSON.stringify(report);

it("answers health checks without a token", async () => {
  const response = await createIngestServer({ store, tokens: ["t"] }).inject("/health");
  expect(response.statusCode).toBe(200);
});

it("refuses to start without tokens", async () => {
  expect(() => createIngestServer({ store, tokens: [] })).toThrow(/at least one token/);
  expect(() => createIngestServer({ store, tokens: [" "] })).toThrow(/at least one token/);
  await expect(start({ STILE_TOKENS: " , " })).rejects.toThrow(/STILE_TOKENS/);
});

it("saves a valid report, plain or gzipped", async () => {
  expect((await post(json)).statusCode).toBe(200);
  expect((await post(gzipSync(json), { "content-encoding": "gzip" })).statusCode).toBe(200);
  expect(saved).toEqual([report, report]);
});

it.each(["", "Bearer wrong", "Bearer secon", "second", "Basic second"])("rejects authorization %p", async (value) => {
  expect((await post(json, { authorization: value })).statusCode).toBe(401);
  expect(saved).toEqual([]);
});

it("rejects bad bodies with 400", async () => {
  for (const [payload, headers] of [
    ["{not json", {}],
    ["{}", {}],
    ["null", {}],
    [json, { "content-encoding": "gzip" }],
  ] as const) {
    expect((await post(payload, headers)).statusCode).toBe(400);
  }
  expect(saved).toEqual([]);
});

it("limits the size as sent and decompressed", async () => {
  const big = JSON.stringify({ ...report, errors: [{ message: "x".repeat(10_000) }] });
  expect((await post(big, {}, 2000)).statusCode).toBe(413);
  const zipped = gzipSync(big);
  expect(zipped.length).toBeLessThan(2000);
  expect((await post(zipped, { "content-encoding": "gzip" }, 2000)).statusCode).toBe(413);
  expect(saved).toEqual([]);
});

it("rejects other encodings and content types", async () => {
  expect((await post(json, { "content-encoding": "br" })).statusCode).toBe(415);
  expect((await post(json, { "content-type": "text/plain" })).statusCode).toBe(415);
});

it("answers 503 without detail when the store fails", async () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  failure = new Error("db-internal-detail");
  const response = await post(json);
  expect(response.statusCode).toBe(503);
  expect(response.body).not.toContain("db-internal-detail");
  log.mockRestore();
});

it("loads a store from a factory module, and ClickHouse needs a URL", async () => {
  jest.doMock("fake-store", () => () => store, { virtual: true });
  await expect(loadStore({ STILE_STORE: "fake-store" })).resolves.toBe(store);
  await expect(loadStore({})).rejects.toThrow(/CLICKHOUSE_URL/);
});
