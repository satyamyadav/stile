-- Views the Stile dashboards read. "stile dashboard" fills in the path of its SQLite store.
INSTALL sqlite;
LOAD sqlite;

-- The latest scan of each project on each day
CREATE OR REPLACE VIEW stile_days AS
SELECT project, CAST(left(timestamp, 10) AS DATE) AS day, report
FROM sqlite_scan('{{DB}}', 'summaries')
QUALIFY row_number() OVER (PARTITION BY project, left(timestamp, 10) ORDER BY timestamp DESC) = 1;

-- The scores and counts stored in each report
CREATE OR REPLACE VIEW stile_scans AS
SELECT project, day,
  TRY_CAST(json_extract_string(report, '$.scores.overall') AS DOUBLE) AS overall,
  TRY_CAST(json_extract_string(report, '$.scores.adoption') AS DOUBLE) AS adoption,
  TRY_CAST(json_extract_string(report, '$.scores.tokens') AS DOUBLE) AS tokens,
  TRY_CAST(json_extract_string(report, '$.scores.compliance') AS DOUBLE) AS compliance,
  CAST(json_extract_string(report, '$.counts.warnings') AS BIGINT) AS warnings,
  CAST(json_extract_string(report, '$.counts.errors') AS BIGINT) AS errors
FROM stile_days;

-- For totals: on each day with a scan, the day of every project's latest scan so far
CREATE OR REPLACE VIEW stile_current AS
SELECT d.day, d.project, s.day AS scanned
FROM (SELECT * FROM (SELECT DISTINCT day FROM stile_scans), (SELECT DISTINCT project FROM stile_scans)) d
ASOF JOIN stile_scans s ON d.project = s.project AND d.day >= s.day;

CREATE OR REPLACE VIEW stile_findings AS
SELECT project, day, rule, CAST(json_extract(report, '$.rules."' || rule || '"') AS BIGINT) AS findings
FROM (SELECT project, day, report, unnest(json_keys(report, '$.rules')) AS rule FROM stile_days);

-- Each design system's share of the component uses that count towards adoption
CREATE OR REPLACE VIEW stile_systems AS
WITH uses AS (
  SELECT project, day,
    json_extract_string(fact, '$.data.category') AS category,
    json_extract_string(fact, '$.data.system') AS system,
    CAST(json_extract_string(fact, '$.count') AS BIGINT) AS uses
  FROM (SELECT project, day, unnest(CAST(json_extract(report, '$.facts') AS JSON[])) AS fact FROM stile_days)
  WHERE json_extract_string(fact, '$.kind') = 'component'
),
systems AS (SELECT DISTINCT project, system FROM uses WHERE category = 'ds' AND system IS NOT NULL)
SELECT uses.project, uses.day, systems.system,
  COALESCE(sum(uses.uses) FILTER (WHERE uses.system = systems.system), 0) / sum(uses.uses) AS share
FROM uses
JOIN systems ON uses.project = systems.project
WHERE uses.category <> 'ignored'
GROUP BY ALL;

CREATE OR REPLACE VIEW stile_dependencies AS
SELECT DISTINCT project, day, json_extract_string(fact, '$.name') AS name, json_extract_string(fact, '$.value') AS version
FROM (SELECT project, day, unnest(CAST(json_extract(report, '$.facts') AS JSON[])) AS fact FROM stile_days)
WHERE json_extract_string(fact, '$.kind') = 'dependency';

CREATE OR REPLACE VIEW stile_custom AS
SELECT project, day, name, TRY_CAST(json_extract_string(report, '$.scores.custom."' || name || '"') AS DOUBLE) AS score
FROM (SELECT project, day, report, unnest(json_keys(report, '$.scores.custom')) AS name FROM stile_days);
