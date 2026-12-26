/** Validates a report received from outside (schema version 1). */
import { Report } from "./contracts";
import { emptyCounts, SCORE_NAME } from "./scoring";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function validateReport(input: unknown): { report?: Report; problems: string[] } {
  const problems: string[] = [];
  const check = (ok: boolean, message: string) => {
    if (!ok && problems.length < 20) problems.push(message);
  };

  if (!isObject(input)) return { problems: ["report must be an object"] };
  check(input["schemaVersion"] === 1, "schemaVersion must be 1");

  const scan = input["scan"];
  if (isObject(scan)) {
    for (const key of ["scanId", "project", "timestamp", "toolVersion", "scoringVersion"]) {
      check(typeof scan[key] === "string" && scan[key] !== "", `scan.${key} must be a non-empty string`);
    }
    // Stores order scans by comparing these strings
    const timestamp = String(scan["timestamp"]);
    check(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(timestamp) && !Number.isNaN(Date.parse(timestamp)),
      "scan.timestamp must be an ISO 8601 UTC time"
    );
  } else check(false, "scan must be an object");

  const list = (name: string, strings: string[], numbers: string[] = []) => {
    const items = input[name];
    if (!Array.isArray(items)) return check(false, `${name} must be an array`);
    items.forEach((item, i) => {
      if (!isObject(item)) return check(false, `${name}[${i}] must be an object`);
      for (const key of strings) check(typeof item[key] === "string", `${name}[${i}].${key} must be a string`);
      for (const key of numbers) check(Number.isFinite(item[key]), `${name}[${i}].${key} must be a number`);
    });
  };
  list("findings", ["rule", "severity", "file", "message"]);
  for (const item of Array.isArray(input["findings"]) ? input["findings"] : []) {
    check(["info", "warn", "error"].includes(item?.severity), "finding severity must be info, warn or error");
  }
  list("facts", ["rule", "file", "kind", "name"], ["count"]);
  list("errors", ["message"]);

  const counts = input["counts"];
  if (isObject(counts)) {
    for (const key of Object.keys(emptyCounts())) check(Number.isFinite(counts[key]), `counts.${key} must be a number`);
  } else check(false, "counts must be an object");

  const scores = input["scores"];
  if (isObject(scores)) {
    for (const key of ["adoption", "tokens", "compliance", "overall"]) {
      check(scores[key] === null || Number.isFinite(scores[key]), `scores.${key} must be a number or null`);
    }
    const custom = scores["custom"] ?? {};
    check(
      isObject(custom) &&
        Object.entries(custom).every(([name, score]) => SCORE_NAME.test(name) && (score === null || Number.isFinite(score))),
      "scores.custom must hold numbers or nulls under plain names"
    );
  } else check(false, "scores must be an object");

  return problems.length ? { problems } : { report: input as unknown as Report, problems };
}
