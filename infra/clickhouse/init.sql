-- Generated from packages/store-clickhouse/src/schema.ts; a test keeps them equal.

CREATE DATABASE IF NOT EXISTS stile;

CREATE TABLE IF NOT EXISTS stile.stile_reports (
  scanId String,
  project String,
  `timestamp` DateTime64(3, 'UTC'),
  report String
) ENGINE = ReplacingMergeTree
ORDER BY scanId;

CREATE TABLE IF NOT EXISTS stile.stile_scans (
  scanId String,
  project String,
  `timestamp` DateTime64(3, 'UTC'),
  repository String,
  `commit` String,
  branch String,
  toolVersion String,
  scoringVersion String,
  files UInt64,
  checkedFiles UInt64,
  errors UInt64,
  warnings UInt64,
  infos UInt64,
  penalty Float64,
  dsUses UInt64,
  customUses UInt64,
  otherUses UInt64,
  tokenValues UInt64,
  hardcodedValues UInt64,
  adoption Nullable(Float64),
  tokens Nullable(Float64),
  compliance Nullable(Float64),
  overall Nullable(Float64),
  runErrors UInt64,
  custom String
) ENGINE = ReplacingMergeTree
ORDER BY scanId;

-- For tables made before custom scores
ALTER TABLE stile.stile_scans ADD COLUMN IF NOT EXISTS custom String;

CREATE TABLE IF NOT EXISTS stile.stile_findings (
  scanId String,
  project String,
  `timestamp` DateTime64(3, 'UTC'),
  idx UInt32,
  rule String,
  severity String,
  file String,
  line Nullable(UInt32),
  `column` Nullable(UInt32),
  message String
) ENGINE = ReplacingMergeTree
ORDER BY (scanId, idx);

CREATE TABLE IF NOT EXISTS stile.stile_facts (
  scanId String,
  project String,
  `timestamp` DateTime64(3, 'UTC'),
  idx UInt32,
  rule String,
  file String,
  kind String,
  name String,
  value String,
  `count` UInt64,
  category String,
  status String,
  data String
) ENGINE = ReplacingMergeTree
ORDER BY (scanId, idx);
