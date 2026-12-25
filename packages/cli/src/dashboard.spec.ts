import * as fs from "fs";
import { request } from "http";
import { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { createLocalStore } from "@stile/store-local";
import { Report, Store } from "@stile/types";
import { createDashboardServer, ensureDashboardEnv, sourceFiles, syncSources } from "./dashboard";

const report = (scanId: string): Report => ({
  schemaVersion: 1,
  scan: {
    scanId,
    project: "sample",
    timestamp: "2026-01-02T03:04:05.000Z",
    toolVersion: "0.1.1",
    scoringVersion: "1",
  },
  findings: [],
  facts: [],
  counts: {
    files: 1,
    checkedFiles: 1,
    errors: 0,
    warnings: 0,
    infos: 0,
    penalty: 0,
    dsUses: 1,
    customUses: 0,
    otherUses: 0,
    tokenValues: 0,
    hardcodedValues: 0,
  },
  scores: { adoption: 1, tokens: null, compliance: 1, overall: 1 },
  errors: [],
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "stile-dashboard-"));
const count = async (store: Store) => {
  const result = await store.query({ type: "latest" });
  return result.type === "latest" ? result.projects.length : 0;
};

describe("stile dashboard", () => {
  it("creates a private token and password once", () => {
    const dir = path.join(tmp(), "dashboard");
    const first = ensureDashboardEnv(dir);

    expect(first["STILE_TOKEN"]).toMatch(/^[0-9a-f]{48}$/);
    expect(first["SHAPER_ADMIN_PASSWORD"]).not.toBe(first["STILE_TOKEN"]);
    expect(fs.statSync(path.join(dir, ".env")).mode & 0o777).toBe(0o600);
    expect(ensureDashboardEnv(dir)).toEqual(first);
  });

  it("uses the project's store by default, and rejects a missing one", () => {
    const cwd = tmp();
    expect(sourceFiles(undefined, cwd)).toEqual([]);
    expect(() => sourceFiles(["no.db"], cwd)).toThrow(/No database/);

    fs.mkdirSync(path.join(cwd, ".stile"));
    fs.writeFileSync(path.join(cwd, ".stile/stile.db"), "");
    expect(sourceFiles(undefined, cwd)).toEqual([path.join(cwd, ".stile/stile.db")]);
  });

  it("copies each scan once, without writing to the source", async () => {
    const dir = tmp();
    const file = path.join(dir, "source.db");
    const source = createLocalStore(file);
    const hub = createLocalStore(path.join(dir, "hub.db"));
    const seen = new Set<string>();

    await source.save(report("a"));
    const before = fs.readFileSync(file);
    expect(await syncSources([file], hub, seen)).toBe(1);
    expect(await syncSources([file], hub, seen)).toBe(0);
    expect(fs.readFileSync(file).equals(before)).toBe(true);

    await source.save(report("b"));
    expect(await syncSources([file], hub, seen)).toBe(1);

    await source.close?.();
    await hub.close?.();
  });

  describe("server", () => {
    let store: Store;
    let server: ReturnType<typeof createDashboardServer>;
    let port: number;

    /** node:http, as fetch does not allow the Host header to be set */
    const call = (url: string, headers: Record<string, string>, body?: object, method = "POST") =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const outgoing = request({ host: "127.0.0.1", port, path: url, method, headers }, (response) => {
          let text = "";
          response.on("data", (chunk) => (text += chunk));
          response.on("end", () => resolve({ status: response.statusCode ?? 0, body: text }));
        });
        outgoing.on("error", reject);
        outgoing.end(body && JSON.stringify(body));
      });

    const mcp = (message: object, headers: Record<string, string> = {}, method?: string) =>
      call(
        "/mcp",
        { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
        { jsonrpc: "2.0", id: 1, ...message },
        method
      );

    beforeAll(async () => {
      store = createLocalStore(path.join(tmp(), "hub.db"));
      server = createDashboardServer(store, "secret");
      await server.listen({ port: 0, host: "127.0.0.1" });
      port = (server.server.address() as AddressInfo).port;
    });

    afterAll(async () => {
      await server.close();
      await store.close?.();
    });

    it("answers MCP about a report sent to the ingester", async () => {
      const headers = { "content-type": "application/json", authorization: "Bearer secret" };
      expect((await call("/reports", headers, report("sent"))).status).toBe(200);
      expect(await count(store)).toBe(1);

      const answer = await mcp({ method: "tools/call", params: { name: "latest_scores", arguments: {} } });

      expect(answer.status).toBe(200);
      expect(JSON.parse(JSON.parse(answer.body).result.content[0].text).projects[0].scan.scanId).toBe("sent");
    });

    it("accepts only local names and origins", async () => {
      const list = { method: "tools/list" };
      const status = async (headers: Record<string, string>) => (await mcp(list, headers)).status;

      expect(await status({ host: `localhost:${port}`, origin: `http://localhost:${port}` })).toBe(200);
      expect(await status({ host: `evil.example:${port}` })).toBe(403);
      expect(await status({ host: `127.0.0.1:${port + 1}` })).toBe(403);
      expect(await status({ origin: "http://evil.example" })).toBe(403);
      expect(await status({ origin: "null" })).toBe(403);
      expect((await mcp(list, {}, "DELETE")).status).toBe(405);
    });

    it("needs the token for reports", async () => {
      expect((await call("/reports", { "content-type": "application/json" }, report("x"))).status).toBe(401);
    });
  });
});
