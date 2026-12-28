/** Runs against a stub HTTP server, not a real ClickHouse. */
import { readFileSync } from "fs";
import { createServer, IncomingHttpHeaders, Server } from "http";
import { AddressInfo } from "net";
import * as path from "path";
import { computeScores, emptyCounts, Report } from "@stile/types";
import { createClickHouseStore, schema } from "./index";

interface Seen {
  url: URL;
  headers: IncomingHttpHeaders;
  body: string;
}

let server: Server;
let url: string;
let seen: Seen[];
let tables: Record<string, any[]>;
let failWith: number | undefined;

beforeAll((done) => {
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const requestUrl = new URL(request.url ?? "/", "http://stub");
      seen.push({ url: requestUrl, headers: request.headers, body });
      if (failWith) {
        response.writeHead(failWith, { "x-clickhouse-exception-code": "516" });
        return response.end("Code: 516. secret details");
      }
      const insert = /^INSERT INTO stile\.(\w+)/.exec(requestUrl.searchParams.get("query") ?? "");
      if (insert) {
        const name = insert[1] as string;
        (tables[name] ??= []).push(...body.split("\n").map((line) => JSON.parse(line)));
      }
      const reports = tables["stile_reports"] ?? [];
      if (body.startsWith("SELECT count()")) {
        const id = requestUrl.searchParams.get("param_scanId");
        response.write(JSON.stringify({ n: String(reports.filter((r) => r.scanId === id).length) }) + "\n");
      } else if (body.startsWith("SELECT * FROM stile.stile_scans")) {
        for (const row of tables["stile_scans"] ?? []) response.write(JSON.stringify(row) + "\n");
      } else if (body.startsWith("SELECT scanId, kind")) {
        for (const { scanId, kind, name, value, data, count } of tables["stile_facts"] ?? []) {
          response.write(JSON.stringify({ scanId, kind, name, value, data, n: String(count) }) + "\n");
        }
      } else if (body.startsWith("SELECT report")) {
        for (const row of reports) response.write(JSON.stringify({ report: row.report }) + "\n");
      }
      response.end();
    });
  });
  server.listen(0, "127.0.0.1", () => {
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});

afterAll((done) => void server.close(done));

beforeEach(() => {
  seen = [];
  tables = {};
  failWith = undefined;
});

const report = (scanId: string): Report => {
  const counts = { ...emptyCounts(), files: 1, checkedFiles: 1, dsUses: 3, customUses: 1 };
  return {
    schemaVersion: 1,
    scan: { scanId, project: "web", timestamp: "2026-12-01T10:00:00.000Z", toolVersion: "1", scoringVersion: "a" },
    findings: [{ rule: "tokens", severity: "warn", file: "a.tsx", message: "hardcoded", line: 2 }],
    facts: [
      { rule: "component-usage", file: "a.tsx", kind: "component", name: "Button", count: 3, data: { category: "ds" } },
    ],
    counts,
    scores: computeScores(counts),
    errors: [],
  };
};

const store = () => createClickHouseStore({ url, username: "stile", password: "pa55-secret" });

it("creates the database and tables", async () => {
  await store().init();
  expect(seen.map((s) => s.body)).toEqual(schema("stile"));
});

it("keeps infra/clickhouse/init.sql equal to the schema", () => {
  const sql = readFileSync(path.join(__dirname, "../../../infra/clickhouse/init.sql"), "utf8");
  const statements = sql.replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
  expect(statements).toEqual(schema("stile"));
});

// Project names come from reports, and Grafana's quoting does not escape backslashes
it.each([
  ["overview", ["project"], []],
  // The all-projects halves of the headline comparisons
  ["details", ["app", "depth"], ["Adoption", "Token coverage", "Compliance", "Built on the design system"]],
])("filters the %s dashboard by encoded project names only", (name, variables, comparisons) => {
  const file = path.join(__dirname, `../../../infra/grafana/dashboards/${name}.json`);
  const dashboard = JSON.parse(readFileSync(file, "utf8"));
  expect(dashboard.templating.list.map((v: { name: string }) => v.name)).toEqual(variables);
  expect(dashboard.templating.list[0].query).toContain("SELECT DISTINCT hex(project), project ");
  const unfiltered: string[] = [];
  for (const panel of dashboard.panels) {
    if (panel.type === "row") {
      // A collapsed row holds its panels inside, where this loop would not see them
      expect(panel.panels).toEqual([]);
      continue;
    }
    expect(panel.targets.length).toBeGreaterThan(0);
    for (const { rawSql, refId } of panel.targets) {
      const rest = rawSql.split(`hex(project) IN (\${${variables[0]}:singlequote})`).join("");
      // percentencode leaves no quote or backslash
      const safe = rest.split("toUInt8OrZero('${depth:percentencode}')").join("");
      expect(safe).not.toMatch(/\$\{?(project|app|depth)|\[\[/);
      if (rest !== rawSql) continue;
      expect([refId, rawSql]).toEqual(["B", expect.stringContaining(" AS `All projects` FROM ")]);
      unfiltered.push(panel.title);
    }
  }
  expect(unfiltered).toEqual(comparisons);
});

it("saves a scan once, with the report row last", async () => {
  await store().save(report("s1"));
  await store().save(report("s1"));

  const inserts = seen.map((s) => s.url.searchParams.get("query")).filter(Boolean);
  expect(inserts).toEqual(
    ["findings", "facts", "scans", "reports"].map((t) => `INSERT INTO stile.stile_${t} FORMAT JSONEachRow`)
  );
  expect(tables["stile_scans"]).toEqual([
    expect.objectContaining({ scanId: "s1", timestamp: "2026-12-01 10:00:00.000", dsUses: 3, adoption: 0.75 }),
  ]);
  expect(tables["stile_findings"]).toEqual([expect.objectContaining({ idx: 0, line: 2, column: null })]);
  expect(tables["stile_facts"]).toEqual([expect.objectContaining({ category: "ds", count: 3 })]);
});

it("keeps values ClickHouse would reject or wrap within range", async () => {
  const bad = report("s1");
  bad.findings = [{ rule: "r", severity: "warn", file: "a", message: "lone\ud800", line: 2 ** 32 + 5, column: 1e300 }];
  bad.counts.files = 1e25;
  await store().save(bad);

  expect(tables["stile_findings"]).toEqual([
    expect.objectContaining({ line: null, column: null, message: "lone\ufffd" }),
  ]);
  expect(tables["stile_scans"]).toEqual([expect.objectContaining({ files: Number.MAX_SAFE_INTEGER })]);
});

it("answers queries from the stored reports", async () => {
  await store().save(report("s1"));
  const result = await store().query({ type: "latest", project: "web" });
  expect(result).toMatchObject({ type: "latest", projects: [{ scan: { scanId: "s1" } }] });
  expect(seen[seen.length - 1]?.url.searchParams.get("param_project")).toBe("web");
});

it("builds trends from the score and fact rows, not from whole reports", async () => {
  await store().save(report("s1"));
  seen = [];
  const result = await store().query({ type: "trend", days: 36500 });
  expect(result).toMatchObject({ points: [{ day: "2026-12-01", counts: { dsUses: 3 }, scores: { adoption: 0.75 } }] });
  expect(seen.some((s) => s.body.includes("stile_reports"))).toBe(false);
  expect(seen[0].url.searchParams.get("param_since")).toMatch(/^\d{4}-\d\d-\d\d /);
});

it("sends credentials in headers only", async () => {
  await store().save(report("s1"));
  for (const request of seen) {
    expect(request.headers["x-clickhouse-user"]).toBe("stile");
    expect(request.headers["x-clickhouse-key"]).toBe("pa55-secret");
    expect(request.url.href + request.body).not.toContain("pa55-secret");
  }
});

it("reports failures without credentials or server text", async () => {
  failWith = 403;
  await expect(store().save(report("s1"))).rejects.toThrow(/^ClickHouse request failed with status 403 \(code 516\)$/);
});

it("reports an unreachable server", async () => {
  const unreachable = createClickHouseStore({ url: "http://127.0.0.1:1", password: "pa55-secret" });
  await expect(unreachable.init()).rejects.toThrow(/^ClickHouse request failed: could not reach the server$/);
});

it("refuses credentials in the URL and unsafe database names, without echoing them", () => {
  expect(() => createClickHouseStore({ url: "http://u:pa55@host:8123" })).toThrow(
    /^ClickHouse url must not contain credentials; pass username and password instead$/
  );
  expect(() => createClickHouseStore({ url: "pa55 nonsense" })).toThrow(/^ClickHouse url is not a valid URL$/);
  expect(() => createClickHouseStore({ url, database: "a; DROP" })).toThrow(/plain identifier/);
});
