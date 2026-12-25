/** SQLite store built on node:sqlite (TRD section 10). */
import { mkdirSync } from "fs";
import { dirname, resolve } from "path";
import {
  API_VERSION,
  Query,
  Report,
  ReporterFactory,
  runQuery,
  ScoringConfig,
  Store,
  trendReport,
  validateReport,
} from "@stile/types";

interface Statement {
  run(...values: string[]): unknown;
  all(...values: string[]): Array<Record<string, unknown>>;
}

interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

// Loaded through process so module resolvers that do not know "node:sqlite" are bypassed
function openDatabase(file: string, options: { readOnly?: boolean } = {}): Database {
  const { getBuiltinModule } = process as unknown as {
    getBuiltinModule(id: string): { DatabaseSync: new (file: string, options: object) => Database };
  };
  const { DatabaseSync } = getBuiltinModule("node:sqlite");
  return new DatabaseSync(file, options);
}

/** The reports of a store whose scan ids are not in "skip", without writing to it; invalid rows are left out */
export function* readReports(file: string, skip: ReadonlySet<string> = new Set()): Generator<Report> {
  const db = openDatabase(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const one = db.prepare("SELECT report FROM reports WHERE scan_id = ?");
    // One at a time: a long history does not fit in memory at once
    for (const row of db.prepare("SELECT scan_id FROM reports").all()) {
      const id = String(row["scan_id"]);
      if (skip.has(id)) continue;
      const { report } = validateReport(JSON.parse(String(one.all(id)[0]?.["report"])));
      if (report) yield report;
    }
  } finally {
    db.close();
  }
}

/**
 * Keeps a "summaries" table with only what charts read, so that they do not parse
 * every full report again. Adds the reports that are not in it yet.
 */
export function summarize(file: string): void {
  const db = openDatabase(file);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS summaries (
        scan_id TEXT PRIMARY KEY, project TEXT NOT NULL, timestamp TEXT NOT NULL, report TEXT NOT NULL
      );
    `);
    const one = db.prepare("SELECT report FROM reports WHERE scan_id = ?");
    const add = db.prepare("INSERT OR IGNORE INTO summaries (scan_id, project, timestamp, report) VALUES (?, ?, ?, ?)");
    const missing = db.prepare("SELECT scan_id FROM reports WHERE scan_id NOT IN (SELECT scan_id FROM summaries)").all();
    for (const row of missing) {
      const id = String(row["scan_id"]);
      const report = JSON.parse(String(one.all(id)[0]?.["report"])) as Report;
      const rules: Record<string, number> = {};
      for (const { rule } of report.findings) rules[rule] = (rules[rule] ?? 0) + 1;
      add.run(id, report.scan.project, report.scan.timestamp, JSON.stringify({ ...trendReport(report), rules }));
    }
  } finally {
    db.close();
  }
}

/** "scoring" sets the formulas and weights used for totals across projects */
export function createLocalStore(file: string, options: { scoring?: ScoringConfig } = {}): Store {
  mkdirSync(dirname(file), { recursive: true });
  const db = openDatabase(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS reports (
      scan_id TEXT PRIMARY KEY,
      project TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      report TEXT NOT NULL CHECK (json_valid(report))
    );
    CREATE INDEX IF NOT EXISTS reports_project_timestamp ON reports (project, timestamp);
  `);
  let open = true;

  return {
    name: "local",
    apiVersion: API_VERSION,
    async save(report: Report) {
      db.prepare(
        "INSERT INTO reports (scan_id, project, timestamp, report) VALUES (?, ?, ?, ?) ON CONFLICT (scan_id) DO NOTHING"
      ).run(report.scan.scanId, report.scan.project, report.scan.timestamp, JSON.stringify(report));
    },
    async query(query: Query) {
      // Only the scans runQuery can use: the latest of each project, or of each project's day
      const trend = query.type === "trend";
      const since = query.type === "trend" && query.days ? new Date(Date.now() - query.days * 86_400_000).toISOString() : "";
      const ids = db
        .prepare(
          `SELECT scan_id FROM (SELECT scan_id, row_number() OVER (
             PARTITION BY project${trend ? ", substr(timestamp, 1, 10)" : ""} ORDER BY timestamp DESC) AS n
           FROM reports WHERE timestamp >= ?${query.project ? " AND project = ?" : ""}) WHERE n = 1`
        )
        .all(since, ...(query.project ? [query.project] : []));
      const one = db.prepare("SELECT report FROM reports WHERE scan_id = ?");
      const reports = ids.map((row) => {
        const report = JSON.parse(String(one.all(String(row["scan_id"]))[0]?.["report"])) as Report;
        return trend ? trendReport(report) : report;
      });
      return runQuery(reports, query, options);
    },
    async close() {
      if (!open) return;
      open = false;
      db.close();
    },
  };
}

export const localReporter: ReporterFactory = (options: { file?: string } | undefined, run) => ({
  name: "store",
  apiVersion: API_VERSION,
  async send(report) {
    const store = createLocalStore(resolve(run.root, options?.file ?? ".stile/stile.db"));
    try {
      await store.save(report);
    } finally {
      await store.close?.();
    }
  },
});
