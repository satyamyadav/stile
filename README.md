# Stile

**Is your design system actually being used?**

You built components and tokens. Stile shows how much of your product code uses them, where it doesn't, and
whether that is getting better. It reads your code without running it, and your app code stays as it is.

- **One number to track, three to act on.** Adoption (components from your design system), tokens (style values
  from your tokens) and compliance (your rules), from 0 to 1.
- **Findings you can fix.** The file, the line and, where one matches, the token to use.
- **Progress over time.** Each saved scan adds to the history: an HTML report, local charts, or a team dashboard.
- **Built for AI coding agents.** A skill has Claude Code, Codex and others check UI code as they write it, and
  ask before inventing a color or size.
- **Yours to shape.** Add your own rules, scores and destinations without changing Stile.
- **Local by default.** No account and no server needed. Results are sent only where you configure.

For teams with a React design system, or one built on a UI library such as MUI, Ant Design, Chakra or
shadcn/ui. [Who it is for and how it compares](docs/positioning.md).

## Quick start

Requires Node.js 22.13 or later.

```sh
npm install -D @stile/cli
npx stile init                              # creates stile.config.js and tokens.json
npx stile scan                              # runs the rules and the reporters
npx stile report -o stile-report.html       # HTML report from the local store
```

`init` extends `@stile/preset-react` when `package.json`, or that of a workspace, lists `react`; otherwise it writes the default rules. If only workspaces list it, `include` is set to their `src` folders (or the workspace folder). `-d` takes several packages. `report` needs `"store"` in `reporters` and a prior scan.

## Use it from a coding agent

```sh
npx skills add satyamyadav/stile
```

Adds a skill for Claude Code, Codex and others, so that they check UI code as they write it ([details](docs/coding-agents.md#add-the-skill)).

## Guides

- [Setups](docs/setups.md): a complete config for each case
- [How to](docs/how-to.md): design system, tokens, scores, CI, troubleshooting
- [Ways to use it](docs/use-cases.md): CLI only, coding agents, CI, one project or many, dashboards
- [Extending](docs/extending.md): from config to your own rules, reporters and database
- [Getting started](docs/getting-started.md)
- [Token score](docs/tokens.md): write a token file
- [Coding tools](docs/coding-agents.md): `--changed`, `--fail-on` and the MCP server
- [Server](docs/server.md)
- [Dashboard](docs/dashboard.md): local charts and MCP without Docker
- [Local testing](docs/local-testing.md): try a build of this repository

## How it works

```text
your files → loaders → rules → report + scores → reporters → terminal, file, database, server
             read      check     (plugins may add to it)      send

                        http reporter → stile-ingest → store (ClickHouse) → Grafana, MCP
```

`stile scan` runs the first line on your machine or in CI. The second is only for keeping results in one place
([server](docs/server.md)); without it, the `store` reporter saves history in the project.

| Word | What it is |
| --- | --- |
| Scanner | The `stile` CLI: finds the files and runs the stages below |
| Loader | Reads one kind of file into data that rules understand, such as TypeScript or CSS |
| Rule | Checks that data. It reports findings (problems) and facts (what was used, such as a component) |
| Report | The result of one scan: findings, facts, counts and scores |
| Reporter | Sends the report somewhere. Also called an output or transport |
| Ingester | `stile-ingest`, a server that receives reports from the `http` reporter |
| Store | Where reports are kept and queried: SQLite locally, ClickHouse on the server |

## What you can add

A plugin here is code you write or install, then name in the config. Nothing in Stile needs to change.

| Type | Add one to | Name it in | Built in |
| --- | --- | --- | --- |
| Loader | read a new kind of file | `loaders` | `ts`, `css`, `manifest` |
| Rule | check something new | `rules` | `component-usage`, `tokens`, `pattern`, `dependency`, `structure` |
| Plugin | run before and after a scan, or add to the report | `plugins` | none |
| Reporter | send results somewhere else | `reporters` | `terminal`, `json`, `store`, `http`, `s3`, `kafka` |
| Preset | share settings across projects | `extends` | `@stile/preset-react` |
| Store | keep server results in another database | `STILE_STORE` (environment variable) | ClickHouse |

"Plugin" also has the narrow meaning in the third row: a hook around the scan. [Extending](docs/extending.md)
shows working code for these.

## What it measures

A scan produces three scores, each from 0 to 1, or `null` when there is no data to score:

| Score | Formula | Default weight |
| --- | --- | --- |
| `adoption` | design system component uses / all component uses (`ignored` components are left out) | 0.5 |
| `tokens` | token values / (token values + hardcoded values) | 0.3 |
| `compliance` | 1 - penalty / checked files, never below 0 | 0.2 |

`overall` is the weighted average of the scores that are not `null`. It is `null` when both `adoption` and `tokens` are, so compliance alone gives no headline score. Each file's penalty sums its findings (`error` 1, `warn` 0.25), capped at 1; `info` findings do not count. Weights, penalties and formulas can be replaced in `scoring`.

### Your own scores

`scoring.custom` adds scores, such as one for accessibility. There are none unless you set them.

```js
scoring: {
  custom: {
    accessibility: { rules: ["a11y"] },
    // counts towards "overall" next to the built-in weights (0.5, 0.3, 0.2)
    migration: { rules: ["pattern"], weight: 0.2 },
  },
},
```

A custom score is like `compliance`, but counts only the findings of the rules named, which must be enabled. Its findings still count in `compliance` too. `formula: (counts) => ...` replaces the calculation; `counts` then holds only those findings. Scores appear in the terminal, the HTML report, MCP and both dashboards, over time. A total across projects weighs each project by the files it checked.

The `tokens` rule reads TypeScript and JSX, stylesheets (CSS, SCSS, Sass, Less) and Tailwind class names. If you set `include` yourself, list your stylesheets too. Token names code uses that differ from the token file can be listed in `"$aliases"`.

## Commands

| Command | Purpose |
| --- | --- |
| `stile init [-p <dir>] [-d <package...>] [--server [url]] [--no-tokens]` | Create `stile.config.js` listing every setting with its default. It picks `include` from the folders the project has and the design system from a UI folder or known UI library, and creates `tokens.json` from CSS variables, Tailwind and MUI, Ant Design or Chakra themes. Fails if the config exists. |
| `stile server up\|status\|token\|down` | Run ClickHouse, the ingester and Grafana with Docker: see [docs/server.md](docs/server.md). |
| `stile dashboard [--db <file...>]` | Run local dashboards and an MCP server without Docker (macOS and Linux): see [docs/dashboard.md](docs/dashboard.md). `stile dashboard token` prints the token. |
| `stile validate [-c <file>]` | Check the configuration. |
| `stile scan [-c <file>]` | Scan, then send the report to every reporter. Exits 1 if a file cannot be read or parsed, or a reporter fails. Findings alone do not fail the run. |
| `stile scan --fail-on <severity>` | Also exit 1 if there is a finding of `error`, `warn` or `info` severity or above. |
| `stile mcp` | Run the MCP server over stdio (same as `stile-mcp`). |
| `stile scan --changed [ref]` | Scan only files with uncommitted or untracked changes, or changed since the branch left `ref`. Needs git. It only prints: nothing is saved or sent. |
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
| `designSystem.packages` | Packages whose imports count as design system components, or paths to a design system inside the repository (below). |
| `designSystem.ignore` | Packages that are not UI and are left out of adoption. |
| `tokens` | Path to a token file (below). |
| `loaders` | `{ test: RegExp, use }` entries. Defaults: `ts` for JS/TS files, `manifest` for `package.json`. |
| `rules` | Rule name to options; `false` disables. Names are built-in rules or module paths. |
| `plugins` | Names or `[name, options]`; hooks `beforeScan` and `afterScan`. |
| `reporters` | Names or `[name, options]`. Default `["terminal", "json"]`. |
| `scoring` | `{ weights, penalties, formulas, custom }`, see above. |

Your settings override presets; `rules`, `designSystem` and `scoring` merge by key.

### Design system in the repository

An entry of `designSystem.packages` that is a path (`"./src/ui"`, or any file or folder that exists relative to the config, such as `"src/components/ui"`) marks that code as the design system:

- Imports of it count, however they are written: relative, through a `paths` alias or `baseUrl` of `tsconfig.json` or `jsconfig.json` (with `extends`), or through a local barrel that re-exports it.
- Its own files record no component uses.
- A path that starts with `./` or `../` and does not exist is an error.

Aliases are read from the `tsconfig.json` or `jsconfig.json` in the config's folder and in the folders leading to each `include` glob and design system path. Wildcards may be partial (`"@app*"`).

The repository's own packages are resolved the same way, from their manifests only: workspace packages (also when the config sits below the workspace root) and any package among the scanned folders, by `name`, `exports` and `#` `imports`. Where `exports` names several files, those under a condition containing `source` come first and build output last; without a match, the path inside the package or its `src` folder is tried. An alias written literally, such as `packages: ["@/components/ui"]`, matches imports spelled that way only, and the folder's own files are still counted.

### How components are classed

A component made with `styled(X)` has the category of `X`, and so does another name for it: `const Item = Form.Item` or `const { Title } = Typography`, also when exported from a local file. React contexts used as tags (`createContext()` results, and names ending in `Context`) and `Provider` and `Consumer` are ignored.

### Monorepos

`dependency` also reads the `package.json` of each workspace listed in the root `package.json` `workspaces` field or `pnpm-workspace.yaml`.

### Token file

JSON with the groups `color`, `spacing`, `fontSize` and `radius`. Groups may nest; each leaf is `{ "$value": "..." }`, for example `"primary": { "$value": "#0055ff" }` under `color`. Other top-level groups are an error.

## Rules

| Rule | Options | What it does |
| --- | --- | --- |
| `component-usage` | `{}` | Records every JSX element as a `component` fact, categorised `ds`, `custom`, `other` or `ignored`. Feeds `adoption`. |
| `tokens` | `{}` | In style contexts, records token use and reports each hardcoded value, naming a matching token if one exists. Feeds `tokens`. |
| `dependency` | `{ track: [...] }` | Records the installed (or declared) version of each tracked package, and of each design system package. Reports nothing. |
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
| `s3` | `bucket`, `prefix` (`stile`), `region`, `endpoint`, `forcePathStyle`, `timeout` (30000 ms) | One JSON object per scan, `<prefix>/<project>/<day>/<scanId>.json`. Install `@aws-sdk/client-s3`; credentials as usual for AWS. |
| `kafka` | `brokers`, `topic`, `ssl`, `sasl` | One gzipped message per scan, keyed by project. Install `kafkajs`. |

Any reporter also takes `optional: true` (a failure does not fail the scan) and `branches: ["main"]` (send only
from these git branches).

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

Loaders, presets, plugins, reporters and stores: see [docs/extending.md](docs/extending.md).

## Server (optional)

Collects reports from many projects into ClickHouse, with Grafana dashboards. With Docker running:

```sh
npx --no-install stile server up        # or, in this repository: npm run server:up
npx --no-install stile init --server    # in a project
export STILE_TOKEN=$(npx --no-install stile server token)
```

[docs/server.md](docs/server.md) covers the commands, sharing the server, running the parts yourself,
another database and your own ingest server.

## MCP server

`stile-mcp` is a stdio MCP server that lets an AI assistant read scan results.

- Store: `STILE_STORE` if set: `clickhouse`, or a module exporting a store factory, as for `stile-ingest` (its store must implement `query`; give an absolute path). Otherwise ClickHouse if `CLICKHOUSE_URL` is set and `STILE_DB` is not, else the SQLite file at `STILE_DB` (default `.stile/stile.db`, must exist).
- Tools: `latest_scores`, `score_trend`, `findings`, `component_usage`, `dependency_versions`. The score tools also give each design system's share of component uses.
- Scoring: totals use the `scoring` of `stile.config.js` in the current folder, or of the file `STILE_CONFIG` names, as `stile report` does.

Example client entry (the path is an example):

```json
{
  "mcpServers": {
    "stile": {
      "command": "npx",
      "args": ["--no-install", "stile", "mcp"],
      "env": { "STILE_DB": "/absolute/path/to/project/.stile/stile.db" }
    }
  }
}
```

## Future scope

Planned, **not built yet**. Each extension will be named for its type, `@stile/<type>-<name>` (community
packages `stile-<type>-<name>`), and the `plugins` hook will be renamed `hook`, with `plugins` still accepted.

| Type | Planned packages | Later |
| --- | --- | --- |
| Loader | `loader-mdx` | `loader-vue`, `loader-svelte` |
| Rule | `rule-a11y` | |
| Reporter | `reporter-sarif`, `reporter-markdown`, `reporter-webhook` | |
| Hook | `hook-owners` (owning team from `CODEOWNERS`) | |
| Preset | | `preset-next` |
| Store | | `store-postgres` |

You don't have to wait: you can write any of these today as a file or package of your own.
[Extending](docs/extending.md) has working code for each type. A new file type also needs a loader that
converts it into something the rules read.

## Development

```sh
npm install
npm run build       # type-check the sources
npm run test
npm run lint
npm run typecheck   # sources and tests
npm run release:pack                       # pack the CLI and types into dist/release
```
