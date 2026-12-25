/** A Store on ClickHouse, over its HTTP interface. */
import {
  API_VERSION, Counts, emptyCounts, Fact, Query, QueryResult, Report, runQuery, ScoringConfig, Store,
} from "@stile/types";
import { schema } from "./schema";

export { schema };

export interface ClickHouseOptions {
  /** HTTP interface, such as http://localhost:8123. Must not contain credentials. */
  url: string;
  username?: string;
  password?: string;
  database?: string;
  timeoutMs?: number;
  /** Sets the formulas and weights used for totals across projects */
  scoring?: ScoringConfig;
}

export type ClickHouseStore = Store & { init(): Promise<void> };

const text = (value: unknown): string => (value === undefined || value === null ? "" : String(value));
/** Reports come from outside, so bad numbers must not make an insert fail forever */
const uint = (value: unknown): number =>
  Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(Number(value) || 0)));
/** Line and column are UInt32; ClickHouse would wrap a larger number around */
const position = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffffff ? value : null;
/** One JSONEachRow line. ClickHouse rejects unpaired surrogates, so they are replaced. */
const line = (row: object): string =>
  JSON.stringify(row, (_key, value: unknown) =>
    typeof value === "string" ? Buffer.from(value, "utf8").toString("utf8") : value
  );
/** Query parameters are read in ClickHouse's escaped text format */
const escapeParam = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");

function rows(report: Report) {
  const { scan, counts, scores } = report;
  const keys = {
    scanId: scan.scanId,
    project: scan.project,
    timestamp: new Date(scan.timestamp).toISOString().replace("T", " ").replace("Z", ""),
  };
  return {
    stile_findings: report.findings.map((f, idx) => ({
      ...keys,
      idx,
      rule: f.rule,
      severity: f.severity,
      file: f.file,
      line: position(f.line),
      column: position(f.column),
      message: f.message,
    })),
    stile_facts: report.facts.map((f, idx) => ({
      ...keys,
      idx,
      rule: f.rule,
      file: f.file,
      kind: f.kind,
      name: f.name,
      value: text(f.value),
      count: uint(f.count),
      category: text(f.data?.["category"]),
      status: text(f.data?.["status"]),
      data: JSON.stringify(f.data ?? {}),
    })),
    stile_scans: [
      {
        ...keys,
        repository: text(scan.repository),
        commit: text(scan.commit),
        branch: text(scan.branch),
        toolVersion: scan.toolVersion,
        scoringVersion: scan.scoringVersion,
        files: uint(counts.files),
        checkedFiles: uint(counts.checkedFiles),
        errors: uint(counts.errors),
        warnings: uint(counts.warnings),
        infos: uint(counts.infos),
        penalty: counts.penalty,
        dsUses: uint(counts.dsUses),
        customUses: uint(counts.customUses),
        otherUses: uint(counts.otherUses),
        tokenValues: uint(counts.tokenValues),
        hardcodedValues: uint(counts.hardcodedValues),
        adoption: scores.adoption,
        tokens: scores.tokens,
        compliance: scores.compliance,
        overall: scores.overall,
        runErrors: report.errors.length,
        custom: JSON.stringify(scores.custom ?? {}),
      },
    ],
    stile_reports: [{ ...keys, report: JSON.stringify(report) }],
  };
}

export function createClickHouseStore(options: ClickHouseOptions): ClickHouseStore {
  const database = options.database ?? "stile";
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(database)) {
    throw new Error("ClickHouse database must be a plain identifier");
  }
  let base: URL;
  try {
    base = new URL(options.url);
  } catch {
    // The value is not repeated: it may hold a password
    throw new Error("ClickHouse url is not a valid URL");
  }
  if (base.username || base.password || base.searchParams.has("password")) {
    throw new Error("ClickHouse url must not contain credentials; pass username and password instead");
  }

  const headers: Record<string, string> = {};
  if (options.username) headers["X-ClickHouse-User"] = options.username;
  if (options.password) headers["X-ClickHouse-Key"] = options.password;

  /** Sends one statement; `body` is the data of an insert */
  async function send(sql: string, params: Record<string, string> = {}, body?: string): Promise<string> {
    const url = new URL(base);
    url.searchParams.set("wait_end_of_query", "1");
    for (const [name, value] of Object.entries(params)) url.searchParams.set(`param_${name}`, escapeParam(value));
    if (body !== undefined) {
      url.searchParams.set("query", sql);
      // Success must mean the rows are written, not only queued
      url.searchParams.set("async_insert", "0");
    }

    let response: Response;
    let result: string;
    try {
      response = await fetch(url, {
        method: "POST",
        headers,
        body: body ?? sql,
        // Following a redirect would send the password headers elsewhere
        redirect: "error",
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
      result = await response.text();
    } catch {
      throw new Error("ClickHouse request failed: could not reach the server");
    }
    if (!response.ok) {
      // The response text is left out because it can quote report data
      const code = response.headers.get("x-clickhouse-exception-code");
      throw new Error(`ClickHouse request failed with status ${response.status}${code ? ` (code ${code})` : ""}`);
    }
    return result;
  }

  async function select<T>(sql: string, params: Record<string, string> = {}): Promise<T[]> {
    const result = await send(`${sql} FORMAT JSONEachRow`, params);
    return result
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  }

  /**
   * Trend points from the scan and fact tables: full reports for every project and
   * day would not fit in one response.
   */
  async function trendReports(query: Query & { type: "trend" }): Promise<Report[]> {
    const params: Record<string, string> = {};
    const conditions: string[] = [];
    if (query.project) {
      conditions.push("project = {project:String}");
      params["project"] = query.project;
    }
    if (query.days) {
      conditions.push("`timestamp` >= {since:DateTime64(3, 'UTC')}");
      params["since"] = new Date(Date.now() - query.days * 86_400_000).toISOString().replace("T", " ").replace("Z", "");
    }
    const latest =
      `SELECT * FROM ${database}.stile_scans FINAL${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""}` +
      " ORDER BY `timestamp` DESC LIMIT 1 BY project, toDate(`timestamp`)";
    const scans = await select<Record<string, any>>(latest, params);
    const facts = await select<{ scanId: string; kind: string; name: string; value: string; data: string; n: string }>(
      "SELECT scanId, kind, if(kind = 'dependency', name, '') AS name, if(kind = 'dependency', value, '') AS value," +
        ` data, sum(\`count\`) AS n FROM ${database}.stile_facts FINAL` +
        ` WHERE kind IN ('component', 'dependency') AND scanId IN (SELECT scanId FROM (${latest}))` +
        " GROUP BY scanId, kind, name, value, data",
      params
    );

    const byScan = new Map<string, Fact[]>();
    for (const { scanId, kind, name, value, data, n } of facts) {
      let list = byScan.get(scanId);
      if (!list) byScan.set(scanId, (list = []));
      list.push({ rule: "", file: "", kind, name, value, data: JSON.parse(data), count: Number(n) });
    }
    return scans.map((row) => {
      const number = (column: string) => Number(row[column]);
      const score = (column: string) => (row[column] === null ? null : Number(row[column]));
      return {
        schemaVersion: 1,
        scan: {
          scanId: row["scanId"],
          project: row["project"],
          timestamp: `${String(row["timestamp"]).replace(" ", "T")}Z`,
          ...(row["repository"] && { repository: row["repository"] }),
          ...(row["commit"] && { commit: row["commit"] }),
          ...(row["branch"] && { branch: row["branch"] }),
          toolVersion: row["toolVersion"],
          scoringVersion: row["scoringVersion"],
        },
        counts: Object.fromEntries(Object.keys(emptyCounts()).map((key) => [key, number(key)])) as unknown as Counts,
        scores: {
          adoption: score("adoption"), tokens: score("tokens"),
          compliance: score("compliance"), overall: score("overall"),
          ...(row["custom"] && row["custom"] !== "{}" && { custom: JSON.parse(row["custom"]) }),
        },
        findings: [],
        facts: byScan.get(row["scanId"]) ?? [],
        errors: [],
      };
    });
  }

  return {
    name: "clickhouse",
    apiVersion: API_VERSION,

    async init() {
      for (const statement of schema(database)) await send(statement);
    },

    async save(report: Report) {
      const [existing] = await select<{ n: string }>(
        `SELECT count() AS n FROM ${database}.stile_reports WHERE scanId = {scanId:String}`,
        { scanId: report.scan.scanId }
      );
      if (Number(existing?.n) > 0) return;
      // In this order: a scan shows in dashboards only once its details are in,
      // and the report row, which marks the save complete, goes last.
      for (const [name, data] of Object.entries(rows(report))) {
        if (!data.length) continue;
        await send(
          `INSERT INTO ${database}.${name} FORMAT JSONEachRow`,
          {},
          data.map(line).join("\n")
        );
      }
    },

    async query(query: Query): Promise<QueryResult> {
      if (query.type === "trend") return runQuery(await trendReports(query), query, { scoring: options.scoring });
      // Only the scans runQuery can use are fetched
      const params: Record<string, string> = query.project ? { project: query.project } : {};
      const where = query.project ? " WHERE project = {project:String}" : "";
      const found = await select<{ report: string }>(
        `SELECT report FROM ${database}.stile_reports FINAL${where} ORDER BY \`timestamp\` DESC LIMIT 1 BY project`,
        params
      );
      return runQuery(
        found.map((row) => JSON.parse(row.report) as Report),
        query,
        { scoring: options.scoring }
      );
    },
  };
}
