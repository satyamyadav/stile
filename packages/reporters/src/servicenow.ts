/** One record per scan in a ServiceNow table, through the Table API */
import { API_VERSION, Report, ReporterFactory } from "@stile/types";
import { deliver } from "./http";

export interface ServiceNowOptions {
  /** The instance, such as https://dev12345.service-now.com */
  url: string;
  /** Table name, such as u_stile_scan */
  table: string;
  username: string;
  password: string;
  /** Milliseconds per attempt, default 30000 */
  timeout?: number;
  /** Extra attempts after the first, default 3 */
  retries?: number;
  /** Milliseconds before the first retry, doubling each time, default 500 */
  backoff?: number;
}

/** Problems are reported here, before any request, and never echo a value */
function parseOptions(options: ServiceNowOptions | undefined) {
  const fail = (problem: string): never => {
    throw new Error(`servicenow reporter: ${problem}`);
  };
  const { url, table, username, password, timeout = 30000, retries = 3, backoff = 500 } =
    options ?? ({} as ServiceNowOptions);

  let base: URL;
  try {
    base = new URL(url);
  } catch {
    return fail("url must be the https address of the instance");
  }
  // The password goes in a header, so plain http is for this machine only
  const local = base.protocol === "http:" && ["127.0.0.1", "localhost"].includes(base.hostname);
  if (base.protocol !== "https:" && !local) fail("url must be the https address of the instance");
  if (typeof table !== "string" || !/^[a-z0-9_]+$/.test(table)) fail("table must be a table name, such as u_stile_scan");
  if (typeof username !== "string" || !username || username.includes(":")) fail("username is required");
  if (typeof password !== "string" || !password) fail("password is required");
  if (!Number.isFinite(timeout) || timeout <= 0) fail("timeout must be a number above 0");
  if (!Number.isInteger(retries) || retries < 0) fail("retries must be an integer of 0 or more");
  if (!Number.isFinite(backoff) || backoff < 0) fail("backoff must be a number of 0 or more");

  return { target: new URL(`${base.origin}/api/now/table/${table}`), table, username, password, timeout, retries, backoff };
}

/** Column names and values; empty means no data */
function record({ scan, scores, counts }: Report): Record<string, string | number> {
  return {
    u_scan_id: scan.scanId,
    u_project: scan.project,
    // ServiceNow reads this form, in UTC
    u_scanned_at: new Date(scan.timestamp).toISOString().slice(0, 19).replace("T", " "),
    u_commit: scan.commit ?? "",
    u_branch: scan.branch ?? "",
    u_overall: scores.overall ?? "",
    u_adoption: scores.adoption ?? "",
    u_tokens: scores.tokens ?? "",
    u_compliance: scores.compliance ?? "",
    u_errors: counts.errors,
    u_warnings: counts.warnings,
    u_files: counts.files,
  };
}

export const servicenow: ReporterFactory = (options?: ServiceNowOptions) => {
  const { target, table, username, password, timeout, retries, backoff } = parseOptions(options);
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
  };

  return {
    name: "servicenow",
    apiVersion: API_VERSION,
    remote: true,
    async send(report) {
      const sent = record(report);
      // shortcut: a retry after a lost reply can add a second record, so make u_scan_id unique in the table
      await deliver({
        target, headers, body: JSON.stringify(sent), timeout, retries, backoff, secret: password,
        async check(response) {
          const reply = (await response.json().catch(() => undefined)) as { result?: Record<string, unknown> } | undefined;
          // A sleeping developer instance answers 200 with a web page
          if (!reply?.result?.["sys_id"]) return "the reply is not a new record; is the instance awake?";
          // ServiceNow drops values for columns a table does not have
          const missing = Object.keys(sent).filter((column) => !(column in (reply.result as object)));
          return missing.length ? `table ${table} has no column ${missing.join(", ")}; the record was saved without it, so add the column and scan again` : undefined;
        },
      });
    },
  };
};
