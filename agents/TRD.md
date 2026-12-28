# Stile Technical Requirements Document

**Project:** Stile, design system analytics and adherence
**Author:** Satyam Yadav
**Date:** December 2026
**Version:** 2.0 (replaces 1.2)

This document describes the design of the current code. Version 1.2 had the defects listed in [`GAPS.md`](../GAPS.md). Section 13 covers the differences.

---

## 1. Overview

Stile is an open-source tool that measures how well codebases use a design system. It scans source code, scores the result, and sends the report wherever the user wants it.

The idea: **ship an architecture with working defaults, give users full control, and make extending it easy through one opinionated way of doing it.**

What differs between user projects, and so must be configurable: file structure, design tokens, tech stack, what to track, what counts as a violation, how scores are calculated, and where results go.

## 2. Goals

- Measure design system **adoption**, **token coverage** and **compliance**.
- Be useful from the terminal with no infrastructure.
- Make every stage replaceable, with a default implementation shipped.
- Let users add common checks through configuration, without writing code.
- Track arbitrary facts, such as framework versions.
- Work for one project scanned daily or many projects reporting to one place.
- Let AI tools query the results through MCP.

### Non-goals

- Replacing ESLint, Stylelint or formatters. General code quality, accessibility and formatting rules are out of scope.
- Shipping UI components.
- Building a scheduler. CI or cron runs the scans.
- Building a custom dashboard application. The small setup produces a static report; the large setup uses Grafana.
- Locking users to a database or visualization tool.

## 3. Architecture

```mermaid
flowchart LR
    FILES[Files] --> LOADERS[Loaders] --> RULES[Rules] --> REPORT[Report] --> REPORTERS[Reporters]
    PLUGINS[Plugins] -. hook the whole run .-> RULES
    REPORTERS --> TERM[Terminal / JSON]
    REPORTERS --> LOCAL[(Local store)]
    REPORTERS --> HTTP[HTTP] --> INGEST[Ingester] --> BIG[(ClickHouse)]
    LOCAL --> STATIC[HTML report]
    LOCAL --> MCP[MCP server]
    BIG --> GRAFANA[Grafana]
    BIG --> MCP
```

| Stage | Job | Default shipped | Others can add |
|---|---|---|---|
| Loader | Turn a file into something analyzable | JS, TS, JSX, TSX; package manifest | Vue, Svelte, CSS-in-JS |
| Rule | Emit findings and facts for a file | Section 6 | Team-specific checks |
| Plugin | Hook the whole run | None yet | Cross-file analysis |
| Reporter | Send the report somewhere | Terminal, JSON, local store, HTTP | S3, Kafka |
| Ingester | Receive and validate reports | HTTP service | Kafka consumer |
| Store | Save and query reports | Local (SQLite or DuckDB), ClickHouse | Postgres and others |

Remote databases are written **only** by the ingester. The CLI never holds database credentials.

## 4. Contracts

All contracts live in `@stile/types`. Extensions depend on that package only, never on the core or on each other. Each extension declares the `apiVersion` it was built for, and the core refuses one it does not support.

```typescript
interface Loader<T = unknown> {
  name: string;
  apiVersion: 1;
  load(file: SourceFile): LoadResult<T> | Promise<LoadResult<T>>;
}

interface LoadResult<T> {
  kind: string;          // for example "ts-ast"
  data: T;
  sourceMap?: SourceMap; // required if positions differ from the original file
}

interface Rule<Options = unknown> {
  name: string;
  apiVersion: 1;
  accepts: string[];     // LoadResult kinds
  after?: string[];      // rules that must run first
  run(ctx: RuleContext, options: Options): void | Promise<void>;
  checks?: boolean;      // false if the rule only records facts
  files?: string[];      // extra files to read, such as package.json
}

interface RuleContext {
  file: SourceFile;
  input: LoadResult<unknown>;
  designSystem: DesignSystem;
  report(finding: FindingInput): void;
  fact(fact: FactInput): void;
  share<T>(key: string, value: T): void; // visible to later rules on this file
  use<T>(key: string): T | undefined;
}

interface Plugin {
  name: string;
  apiVersion: 1;
  beforeScan?(run: RunContext): void | Promise<void>;
  afterScan?(run: RunContext, report: Report): void | Promise<void>;
}

interface Reporter {
  name: string;
  apiVersion: 1;
  send(report: Report): Promise<void>;
}

interface Store {
  name: string;
  apiVersion: 1;
  save(report: Report): Promise<void>; // saving the same scanId twice changes nothing
  query(query: Query): Promise<QueryResult>;
}
```

`Query` is defined with the report schema (build step 2). It is shared by the HTML report and the MCP server.

### Rules of the contracts

- **Loaders prepare input; rules read it.** Rules never modify source, so results don't depend on rule order and line numbers stay correct.
- **Findings and facts are different.** A finding says something is wrong. A fact is something to track, such as `react = 18.2.0` or one use of `Button`. Facts never lower compliance.
- **The core fills in identity.** Rules supply the message, position and data. The core adds rule name, file path and severity.
- **Defaults use the public interfaces.** No default has a private shortcut.
- **An interface is added only with a real default behind it.**

## 5. Configuration

One file, `stile.config.js`, in the project root. **All relative paths resolve against the config file's folder.**

```js
export default {
  project: "checkout-web",            // required, stable across machines
  extends: ["@stile/preset-react"],
  include: ["apps/*/src/**"],
  exclude: ["**/*.test.*"],           // added to the default excludes
  designSystem: {
    packages: ["@acme/ui"],
    ignore: ["react-router-dom"],     // not UI, left out of adoption
  },
  tokens: "./tokens.json",
  loaders: [{ test: /\.[jt]sx?$/, use: "ts" }],
  rules: {
    "component-usage": {},
    "tokens": { severity: "warn" },
    "dependency": { track: ["react", "typescript"] },
    "pattern": [{ id: "no-moment", import: "moment", severity: "error" }],
    "./stile/rules/no-legacy-theme.js": { severity: "error" },
  },
  plugins: [],
  reporters: [
    "terminal",
    ["json", { file: "stile-report.json" }],
    ["http", { url: "https://stile.internal", token: process.env.STILE_TOKEN, optional: false }],
  ],
  scoring: { weights: { adoption: 0.5, tokens: 0.3, compliance: 0.2 } },
};
```

- Default excludes: `node_modules`, `dist` and `build`, at any depth.
- A rule is turned off with `false`.
- The ingester and store have their own server-side config in the same style.
- `stile validate` runs the same validation as `stile scan`, and checks that every named extension loads.

### Levels of control

1. **Preset:** name the design system and run.
2. **Configure:** change rules, severities and weights.
3. **Extend:** write a loader, rule, plugin, reporter or store against the public contracts.

## 6. Default rules

| Rule | Covers | Emits |
|---|---|---|
| `component-usage` | Each JSX component use, classed as design system, custom, other UI or ignored | Facts |
| `tokens` | Values in covered style properties: token or hardcoded | Facts and findings |
| `pattern` | Banned imports, props or text | Findings |
| `dependency` | Versions of chosen packages | Facts |
| `structure` | File locations and names | Findings |
| `deprecated` | Uses of listed design system components | Findings |
| `a11y` | Icon-only design system controls with no accessible name | `info` findings and `check` facts |

- `tokens` reads TypeScript, stylesheets (CSS, SCSS, Less) and Tailwind class names. A var() fallback is not flagged.
- Component classification resolves imports, including aliases and namespace members (`M.Card`).
- `tokens` covers color, spacing, font size and radius to start. Bare numbers in `sx` and in design system component props are theme scale steps and are not flagged.
- `component-usage` ignores context providers, consumers and contexts used as tags. A `styled(X)` component, a member alias (`const Item = Form.Item`) and a destructured name (`const { Title } = Typography`) have the category of their source.
- A design system inside the repository is named by path in `designSystem.packages`. The core fills `DesignSystem.paths` and `DesignSystem.aliases` (from tsconfig and jsconfig `paths` and `baseUrl`, and from the `name`, `exports` and `imports` of the repository's package manifests; nothing is run). An alias prefix ending in `/` or empty matches by prefix, one with `*` is a pattern, any other is exact; files in those paths record no component facts.
- `dependency` reads workspace manifests too; a rule's `files` may be a function of the project root.
- `pattern` is limited to imports, props and text. Anything more complex is a custom rule.

## 7. Scoring

Scores are calculated by the core from findings and facts, after the scan, using the functions in `@stile/types`, which stores share. Raw counts are always stored, so changing a formula does not require a rescan.

| Score | Formula | Default weight |
|---|---|---|
| Adoption | `ds / (ds + custom + otherUI)`, counting component uses; ignored packages excluded | 0.5 |
| Token coverage | `tokenValues / (tokenValues + hardcodedValues)` | 0.3 |
| Compliance | `1 - sum(filePenalty) / checkedFiles` | 0.2 |

- `filePenalty = min(1, errors × 1 + warnings × 0.25)`. `info` findings cost nothing.
- A **checked file** is one that at least one finding-producing rule ran on.
- **Overall** is the weighted mean of the scores that have data. Weights are renormalized over those. It is `n/a` when both adoption and token coverage are `n/a`: compliance alone gives no headline score. Totals follow the same rule.
- A score with a zero denominator is `n/a`, never 100%.
- Scores are stored from 0 to 1 and shown as percentages.

Example: adoption 60%, token coverage 80% and compliance 90% give `30 + 24 + 18 = 72`.

Adoption is `n/a` when no design system package or path is configured, and token coverage is `n/a` without a token file. Users can change weights and penalties in config, or replace a formula with a function. Each report records a `scoringVersion` (a hash of the scoring config and a revision of the built-in definitions) so trends can show when the definition changed.

## 8. Report

The report schema is the one fixed contract between scanning, ingestion and storage. It is versioned.

```typescript
interface Report {
  schemaVersion: 1;
  scan: {
    scanId: string;          // UUID, unique per run
    project: string;         // from config
    repository?: string;     // remote URL with credentials removed
    commit?: string;         // from the scanned repository
    branch?: string;
    timestamp: string;
    toolVersion: string;
    scoringVersion: string;
  };
  findings: Finding[];       // file paths are relative to the project root
  facts: Fact[];
  counts: Counts;            // raw numerators and denominators
  scores: { adoption: number | null; tokens: number | null; compliance: number | null; overall: number | null };
  errors: RunError[];
}
```

### Aggregation

- "Current" values use the **latest scan per project**.
- Trends use the latest scan per project per day.
- Totals across projects add raw counts, then calculate scores.

## 9. Failures and security

| Failure | Behaviour |
|---|---|
| An extension fails to load | The run fails |
| A loader, rule or plugin throws | The run fails, naming the file and extension |
| A file cannot be read or parsed | Recorded in `errors`; the run exits non-zero |
| No files match | The run fails |
| A reporter fails | Other reporters still run; the exit code is non-zero unless it is marked `optional` |

- Local reporters run before network reporters.
- Success is reported only after it happens.
- Secrets come from environment variables, and are never logged. Errors never print request headers or bodies.
- The ingester requires authentication, validates every report, and accepts large reports (compressed or in parts).
- Ingestion is idempotent on `scanId`.

### Token file

Top-level groups `color`, `spacing`, `fontSize` and `radius`, nested as needed, with leaves written as `{ "$value": "..." }`, following the W3C design token format.

```json
{ "color": { "primary": { "$value": "#0055ff" } }, "spacing": { "md": { "$value": "8px" } } }
```

## 10. Data exploration

Not part of the scanner. It ships as optional packages.

| Setup | Store | View |
|---|---|---|
| Small: one project or a few | Local SQLite (`node:sqlite`) | Static HTML report from `stile report` |
| Large: many projects | ClickHouse | Grafana dashboards |

The **MCP server** is read-only and queries either store through the `Store.query` contract, so AI tools can ask about adoption, violations and trends.

## 11. Packages

Nx monorepo, TypeScript.

```
packages/
├── types/            # contracts, report schema, scoring and query semantics
├── core/             # config and pipeline; depends on types
├── cli/              # scan, validate, report, init
├── loaders/          # ts and manifest
├── rules/            # default rules
├── reporters/        # terminal, json, http
├── store-local/      # SQLite store, "store" reporter, HTML report
├── store-clickhouse/
├── ingest/           # HTTP ingestion service
├── mcp/              # read-only MCP server
├── preset-react/
└── examples/         # sample app with hand-counted results, end-to-end tests
infra/                # ClickHouse and Grafana
```

Node 22.13 or later. `npm run release:pack` bundles `@stile/cli` (with `stile`, `stile-ingest` and `stile-mcp`) and builds `@stile/types` for extension authors. Third-party extensions are named `stile-loader-*`, `stile-rule-*`, `stile-plugin-*`, `stile-reporter-*` or `stile-store-*`.

## 12. Build order

| Step | Work | Done when |
|---|---|---|
| 0 | Fix defects in the current code that carry forward: token leak, `rootDir`, export status | A test reproduces each and passes |
| 1 | Scanner: contracts, loaders, rules, scoring, terminal and JSON reporters | Scores match hand-counted values on a sample app, and the published package runs in an outside repository |
| 2 | Report schema and identity | Schema is versioned and validated; `Query` is defined |
| 3 | Small setup: local store and HTML report | A daily scan shows a trend, and rescanning doesn't change totals |
| 4 | MCP server | An AI tool can answer adoption and violation questions from the local store |
| 5 | Large setup: ingester, ClickHouse, Grafana | Several projects report to one place with correct totals |
| 6 | Easier setup on a real project (below) | On a fresh Tailwind project, `stile init` then `stile scan` gives an adoption and a token score without editing files |

### Step 6: easier setup

- **Token file.** `stile init` builds `tokens.json` from what the project already declares: CSS custom properties, Tailwind 4 `@theme` blocks, the Tailwind config and (step 7) MUI, Ant Design and Chakra themes. Project code is parsed, never run. An existing token file is used, never overwritten. `--no-tokens` skips this.
- **Design system.** Without `-d`, `init` picks a UI folder in the repository (such as `components/ui`), else a known UI library in the dependencies, and says what it picked and why.
- **Per design system.** With several `designSystem.packages`, each design system use records which entry it came from (`data.system` on the component fact). The terminal and HTML reports show each entry's share of all component uses; the shares add up to adoption. The report schema does not change.

### Planned for the next release

Version 0.2.0 is published once all of these are done. The order is a proposal.

Every dashboard shows progress, so all data it reads is a time series: each scan is kept with its time, and views plot scores and counts over time.

| Step | Work | Done when |
|---|---|---|
| 7 | Tokens from JavaScript themes (MUI, Ant Design, Chakra), parsed and never run | `init` on an MUI project gives a token score |
| 8 | Light dashboard with MCP built in (below) | One command shows several projects without Docker, and an AI tool connected to it answers questions about them |
| 9 | Better dashboards: adoption per design system and custom scoring in Grafana and MCP | Their numbers match `stile report`. Grafana totals cannot run custom formulas, so across several projects they average the stored scores |
| 10 | Tracking across projects and versions, such as React and design system versions | A version change shows over time |
| 11 | More destinations | A scan arrives there through a reporter |

### Step 8: light dashboard

`stile dashboard` runs on the user's machine with no Docker:

- **Dashboards:** Shaper (MPL-2.0), a pinned release downloaded on first use and checked against its SHA-256. Stile ships the dashboard files. Shaper gets an admin password, with editing and sharing off. macOS and Linux only.
- **Data:** one SQLite store kept by the dashboard. `--db` adds project stores, which are copied into it and kept up to date. The `http` reporter can also send scans to it, with a token. Every view is a time series and uses the scores stored in each report.
- **MCP:** Stile's own server over HTTP, read-only, on the same store. Stile calls no AI service; the user connects their own AI tool.
- Both listen on 127.0.0.1 only. Rill was tried and rejected: it listens on all interfaces with no password.

S3 and Kafka reporters follow when someone needs them.

## 13. Changes from version 1.2

| Topic | 1.2 | 2.0 |
|---|---|---|
| Loaders | Rejected in favour of plugins only | A loader stage before rules |
| Extensions | One `StilePlugin` type | Rules per file, plugins per run |
| Rule input | Raw source string | Loader output |
| Rules sharing data | Not allowed | `share` and `use`, ordered by `after` |
| Exporter | Called by the core, not a plugin | Pluggable reporters; the core depends on none |
| `@stile/loader` | Database ingestion | Renamed to ingester, with a separate store |
| Scoring | Undefined | Section 7 |
| Small setup and MCP | None | Section 10 |
| Order | Exporter, loader, Grafana | Useful locally first, large setup last |

The 1.2 phase and task lists are retired. Progress is tracked against section 12.

## 14. Testing

- Unit tests per package.
- Each default rule has inputs that must be flagged and inputs that must not.
- End-to-end tests run the built CLI from a folder other than the project, and assert which files were scanned and what the scores are.
- A contract test suite that third-party extensions can run.
- Tests do not skip or pass on environment errors.

## 15. Decisions and open questions

Decided during the build:

- The local store is SQLite, built into Node.
- Postgres, S3 and Kafka are not included.
- No preset applies by default; `stile init` adds the React preset to React projects.
- `--path` is gone; `include` selects what is scanned.

Open:

1. Should token drift remain a goal, and what would it measure beyond token coverage over time?
2. Should reports be uploadable in parts, beyond gzip?
3. `stile report` applies the configured scoring to totals; the MCP server, ClickHouse queries and Grafana use the defaults. Should they accept custom scoring?
