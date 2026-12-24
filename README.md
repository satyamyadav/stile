# Stile

Stile measures how far a codebase uses its design system: how many components come from it, how many style values come from design tokens, and how well the code follows your rules. Version 2.0 is a pipeline of replaceable parts: loaders read files, rules check them, reporters send results, and a store keeps history.

Requires Node.js 22.13 or later. Stile is not yet published to npm; install it from this repository. The design is in `agents/TRD.md`. The ClickHouse and Grafana setup has never been run for real.

## What it measures

A scan produces three scores, each from 0 to 1, or `null` when there is no data to score:

| Score | Formula | Default weight |
| --- | --- | --- |
| `adoption` | design system component uses / all component uses (`ignored` components are left out) | 0.5 |
| `tokens` | token values / (token values + hardcoded values) | 0.3 |
| `compliance` | 1 - penalty / checked files, never below 0 | 0.2 |

`overall` is the weighted average of the scores that are not `null`. Each file's penalty sums its findings (`error` 1, `warn` 0.25), capped at 1; `info` findings do not count. Weights, penalties and formulas can be replaced in `scoring`.

## Quick start

```sh
# In the stile repository, then in the project to measure
npm install && npm run release:pack   # writes dist/release/stile-cli-0.1.0.tgz
npm install -D /path/to/stile/dist/release/stile-cli-0.1.0.tgz
npx stile init -d @your-org/design-system   # creates stile.config.js
npx stile scan                              # runs the rules and the reporters
npx stile report -o stile-report.html       # HTML report from the local store
```

`init` extends `@stile/preset-react` when `package.json` lists `react`; otherwise it writes the default rules. `-d` takes several packages. `report` needs `"store"` in `reporters` and a prior scan.

## Commands

| Command | Purpose |
| --- | --- |
| `stile init [-p <dir>] [-d <package...>]` | Create `stile.config.js`. Fails if it exists. |
| `stile validate [-c <file>]` | Check the configuration. |
| `stile scan [-c <file>]` | Scan, then send the report to every reporter. Exits 1 if a file cannot be read or parsed, or a reporter fails. Findings alone do not fail the run. |
| `stile report [-c <file>] [-o <file>] [--days <n>]` | Write an HTML report from the local store (default `stile-report.html`). |

`validate`, `scan` and `report` take `-c` (default `stile.config.js`).

## Configuration

`stile.config.js` is a CommonJS module:

```js
module.exports = {
  project: "sample-app",
  designSystem: { packages: ["@acme/ui"], ignore: ["react-router-dom"] },
  tokens: "./tokens.json",
  rules: {
    "component-usage": {},
    tokens: {},
    dependency: { track: ["react"] },
    pattern: [{ id: "no-moment", import: "moment", severity: "error" }],
  },
  reporters: ["terminal", ["json", { file: "stile-report.json" }]],
};
```

| Setting | Meaning |
| --- | --- |
| `project` | Required. A stable name for the codebase, the same on every machine. |
| `extends` | Presets, applied first. Built in: `"@stile/preset-react"` (scans `src/**/*`, skips tests, enables the React-relevant rules). |
| `include` | Globs of files to scan. Default `["src/**/*"]`. |
| `exclude` | Extra globs. `node_modules`, `dist` and `build` are always excluded. |
| `designSystem.packages` | Packages whose imports count as design system components. |
| `designSystem.ignore` | Packages that are not UI and are left out of adoption. |
| `tokens` | Path to a token file (below). |
| `loaders` | `{ test: RegExp, use }` entries. Defaults: `ts` for JS/TS files, `manifest` for `package.json`. |
| `rules` | Rule name to options; `false` disables. Names are built-in rules or module paths. |
| `plugins` | Names or `[name, options]`; hooks `beforeScan` and `afterScan`. |
| `reporters` | Names or `[name, options]`. Default `["terminal", "json"]`. |
| `scoring` | `{ weights, penalties, formulas }`, see above. |

Your settings override presets; `rules`, `designSystem` and `scoring` merge by key.

### Token file

JSON with the groups `color`, `spacing`, `fontSize` and `radius`. Groups may nest; each leaf is `{ "$value": "..." }`, for example `"primary": { "$value": "#0055ff" }` under `color`. Other top-level groups are an error.

## Rules

| Rule | Options | What it does |
| --- | --- | --- |
| `component-usage` | `{}` | Records every JSX element as a `component` fact, categorised `ds`, `custom`, `other` or `ignored`. Feeds `adoption`. |
| `tokens` | `{}` | In style contexts, records token use and reports each hardcoded value, naming a matching token if one exists. Feeds `tokens`. |
| `dependency` | `{ track: [...] }` | Records the installed (or declared) version of each tracked package. Reports nothing. |
| `pattern` | `[{ id, import \| prop \| text, severity?, message? }]` | `import` bans a package and its subpaths. `prop` bans `"Component.prop"`, or `"prop"` on any element. `text` bans text as written. |
| `structure` | `{ rules: [{ id, files, mustBeIn?, name?, severity?, message? }] }` | `files` is a glob. `mustBeIn` is a folder the matching files must sit in, at any depth. `name` is a regular expression for the file name without its extension. |

Each list entry needs an `id`; `severity` is `info`, `warn` or `error`; unknown settings are errors. Rules with `checks: true` count their files towards `compliance`.

## Reporters

| Reporter | Options | Output |
| --- | --- | --- |
| `terminal` | `maxFindings` (default 50) | Prints findings and a summary. |
| `json` | `file` (default `stile-report.json`, relative to the project root) | Writes the full report as JSON. |
| `store` | `file` (default `.stile/stile.db`) | Saves the report to a local SQLite database, used by `stile report` and `stile-mcp`. |
| `http` | `url`, `token?`, `timeout` (30000 ms), `retries` (3), `backoff` (500 ms) | Posts the report to `<url>/reports` with `Authorization: Bearer <token>`. Runs last. |

## Writing a custom rule

A rule is a plain object that matches the `Rule` contract in `packages/types/src/contracts.ts`:

- `name`, `apiVersion` (`1`), `accepts` (`"ts-ast"` or `"manifest"`), `checks`; optional `after`, `files`, `validate(options)`
- `run(context, options)`: `context.file` has `path`, `absolutePath`, `content`; `context.report({ message, severity, line, column })` and `context.fact({ kind, name, value, count, data })`

A working rule that flags `console.log(` calls, saved as `rules/no-console.js` and enabled with `"./rules/no-console.js": { severity: "warn" }`:

```js
// rules/no-console.js
module.exports = {
  name: "no-console",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  run({ file, report }, options) {
    file.content.split("\n").forEach((text, index) => {
      const column = text.indexOf("console.log(");
      if (column !== -1) {
        report({
          message: "console.log left in code",
          severity: options.severity ?? "warn",
          line: index + 1,
          column: column + 1,
        });
      }
    });
  },
};
```

Reporters and stores follow the same pattern. See `packages/types/src/contracts.ts`.

## Server (optional)

The server side receives reports from many projects and stores them for dashboards and queries. It is built from the same packages.

- **`stile-ingest`** receives reports: `POST /reports` (bearer token) and `GET /health`. Environment:
  - `STILE_TOKENS` (required): comma-separated tokens allowed to send reports.
  - `STILE_STORE`: `clickhouse` (default) or a module path exporting a store factory.
  - `CLICKHOUSE_URL` (required for `clickhouse`), `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`.
  - `STILE_HOST` (default `127.0.0.1`), `STILE_PORT` (default `3001`).
- **ClickHouse** schema: `infra/clickhouse/init.sql`. **Grafana** dashboards and datasource: `infra/grafana/`.
- **Compose:** `infra/docker-compose.yml` serves ClickHouse on `127.0.0.1:8123` and Grafana on `127.0.0.1:3000`. Set `CLICKHOUSE_PASSWORD` and `GRAFANA_ADMIN_PASSWORD` in the environment or in `infra/.env` (never commit it). `CLICKHOUSE_USER` defaults to `stile`.

A project sends reports with an `http` reporter: `url` is the ingester, `token` one of `STILE_TOKENS`.

**Not verified:** ClickHouse and Grafana have never been run for real, so the compose file, schema, ingestion and dashboards are untested end to end.

## MCP server

`stile-mcp` is a stdio MCP server that lets an AI assistant read scan results.

- Store: the SQLite file at `STILE_DB` (default `.stile/stile.db`, must exist), unless `STILE_DB` is unset and `CLICKHOUSE_URL` is set, in which case ClickHouse is used.
- Tools: `latest_scores`, `score_trend`, `findings`, `component_usage`, `dependency_versions`.

Example client entry (the path is an example):

```json
{
  "mcpServers": {
    "stile": {
      "command": "npx",
      "args": ["stile-mcp"],
      "env": { "STILE_DB": "/absolute/path/to/project/.stile/stile.db" }
    }
  }
}
```

## Development

```sh
npm install
npm run build       # type-check the sources
npm run test
npm run lint
npm run typecheck   # sources and tests
npm run release:pack                       # pack the CLI and types into dist/release
```
