-- shaperid:stiledesignsystemprogress

SELECT 'Design system progress'::SECTION;

SELECT DISTINCT project::DROPDOWN_MULTI AS Project FROM stile_scans ORDER BY project;

SELECT 'Overall score'::LABEL;
SELECT day::XAXIS, project::CATEGORY, overall::LINECHART_PERCENT
FROM stile_scans WHERE project IN getvariable('Project') ORDER BY day, project;

SELECT 'Adoption'::LABEL;
SELECT day::XAXIS, project::CATEGORY, adoption::LINECHART_PERCENT
FROM stile_scans WHERE project IN getvariable('Project') ORDER BY day, project;

SELECT 'Token coverage'::LABEL;
SELECT day::XAXIS, project::CATEGORY, tokens::LINECHART_PERCENT
FROM stile_scans WHERE project IN getvariable('Project') ORDER BY day, project;

SELECT 'Compliance'::LABEL;
SELECT day::XAXIS, project::CATEGORY, compliance::LINECHART_PERCENT
FROM stile_scans WHERE project IN getvariable('Project') ORDER BY day, project;

SELECT 'Custom scores'::LABEL;
SELECT day::XAXIS, (project || ': ' || name)::CATEGORY, score::LINECHART_PERCENT
FROM stile_custom WHERE project IN getvariable('Project') ORDER BY day, 2;

SELECT 'Warnings'::LABEL;
SELECT day::XAXIS, project::CATEGORY, warnings::LINECHART
FROM stile_scans WHERE project IN getvariable('Project') ORDER BY day, project;

SELECT 'Errors'::LABEL;
SELECT day::XAXIS, project::CATEGORY, errors::LINECHART
FROM stile_scans WHERE project IN getvariable('Project') ORDER BY day, project;

SELECT 'Findings by rule (latest scan of each project so far)'::LABEL;
WITH current AS (SELECT * FROM stile_current WHERE project IN getvariable('Project')),
found AS (SELECT project, day, rule, findings FROM stile_findings),
rules AS (SELECT DISTINCT rule FROM found WHERE project IN getvariable('Project'))
SELECT current.day::XAXIS, rules.rule::CATEGORY, sum(COALESCE(found.findings, 0))::LINECHART AS findings
FROM current
CROSS JOIN rules
LEFT JOIN found ON found.project = current.project AND found.day = current.scanned AND found.rule = rules.rule
GROUP BY current.day, rules.rule
ORDER BY current.day, rules.rule;

SELECT 'Adoption by design system'::LABEL;
SELECT day::XAXIS, (project || ': ' || system)::CATEGORY, share::LINECHART_PERCENT
FROM stile_systems WHERE project IN getvariable('Project') ORDER BY day, 2;

SELECT DISTINCT name::DROPDOWN AS Package FROM stile_dependencies ORDER BY name;

SELECT 'Projects on each version'::LABEL;
WITH current AS (SELECT * FROM stile_current WHERE project IN getvariable('Project')),
found AS (SELECT * FROM stile_dependencies WHERE name = getvariable('Package') AND project IN getvariable('Project')),
versions AS (SELECT DISTINCT version FROM found)
SELECT current.day::XAXIS, versions.version::CATEGORY, count(found.project)::LINECHART AS projects
FROM current
CROSS JOIN versions
LEFT JOIN found ON found.project = current.project AND found.day = current.scanned AND found.version = versions.version
GROUP BY current.day, versions.version
ORDER BY current.day, versions.version;
