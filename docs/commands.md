---
description: Every stile command and option.
---

# Commands

Run each one as `npx --no-install stile ...` in a project that has `@stile/cli`.

| Command | Purpose |
| --- | --- |
| `stile init [-p <dir>] [-d <package...>] [--server [url]] [--no-tokens]` | Create `stile.config.js` listing every setting with its default. It picks `include` from the folders the project has and the design system from a UI folder or known UI library, and creates `tokens.json` from CSS variables, Tailwind and MUI, Ant Design or Chakra themes. Fails if the config exists. |
| `stile server up\|status\|token\|down` | Run ClickHouse, the ingester and Grafana with Docker: see [server](server.md). |
| `stile dashboard [--db <file...>]` | Run local dashboards and an MCP server without Docker (macOS and Linux): see [dashboard](dashboard.md). `stile dashboard token` prints the token. |
| `stile validate [-c <file>]` | Check the configuration. |
| `stile scan [-c <file>]` | Scan, then send the report to every reporter. Exits 1 if a file cannot be read or parsed, or a reporter fails. Findings alone do not fail the run. |
| `stile scan --json` | Scan the whole project and print the findings, scores and counts as JSON. Nothing is saved or sent. |
| `stile scan --fail-on <severity>` | Also exit 1 if there is a finding of `error`, `warn` or `info` severity or above. |
| `stile mcp` | Run the MCP server over stdio (same as `stile-mcp`). |
| `stile scan --changed [ref]` | Scan only files with uncommitted or untracked changes, or changed since the branch left `ref`. Needs git. It only prints: nothing is saved or sent. |
| `stile scan --changed [ref] --json` | Print the findings as JSON, saying which are on lines you added: see [changed files as JSON](pull-requests.md#read-the-result-in-a-script). |
| `stile report [-c <file>] [-o <file>] [--days <n>]` | Write an HTML report from the local store (default `stile-report.html`). |

`validate`, `scan` and `report` take `-c` (default `stile.config.js`).
