/** Table definitions. infra/clickhouse/init.sql holds the same statements for database "stile". */

/**
 * ReplacingMergeTree with a key that is unique per row, so inserting a scan
 * again replaces its rows. Read these tables with FINAL.
 */
const table = (database: string, name: string, orderBy: string, columns: string[]) =>
  `CREATE TABLE IF NOT EXISTS ${database}.${name} (\n  ${columns.join(",\n  ")}\n) ENGINE = ReplacingMergeTree\nORDER BY ${orderBy}`;

export function schema(database: string): string[] {
  const scanKeys = ["scanId String", "project String", "`timestamp` DateTime64(3, 'UTC')"];
  return [
    `CREATE DATABASE IF NOT EXISTS ${database}`,
    table(database, "stile_reports", "scanId", [...scanKeys, "report String"]),
    table(database, "stile_scans", "scanId", [
      ...scanKeys,
      "repository String",
      "`commit` String",
      "branch String",
      "toolVersion String",
      "scoringVersion String",
      "files UInt64",
      "checkedFiles UInt64",
      "errors UInt64",
      "warnings UInt64",
      "infos UInt64",
      "penalty Float64",
      "dsUses UInt64",
      "customUses UInt64",
      "otherUses UInt64",
      "tokenValues UInt64",
      "hardcodedValues UInt64",
      "adoption Nullable(Float64)",
      "tokens Nullable(Float64)",
      "compliance Nullable(Float64)",
      "overall Nullable(Float64)",
      "runErrors UInt64",
      "custom String",
    ]),
    // For tables made before custom scores
    `ALTER TABLE ${database}.stile_scans ADD COLUMN IF NOT EXISTS custom String`,
    table(database, "stile_findings", "(scanId, idx)", [
      ...scanKeys,
      "idx UInt32",
      "rule String",
      "severity String",
      "file String",
      "line Nullable(UInt32)",
      "`column` Nullable(UInt32)",
      "message String",
    ]),
    table(database, "stile_facts", "(scanId, idx)", [
      ...scanKeys,
      "idx UInt32",
      "rule String",
      "file String",
      "kind String",
      "name String",
      "value String",
      "`count` UInt64",
      "category String",
      "status String",
      "data String",
    ]),
  ];
}
