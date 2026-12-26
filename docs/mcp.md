---
description: Let an AI assistant answer questions about your scan results.
---

# MCP server

`stile mcp` (also installed as `stile-mcp`) lets an AI assistant answer questions about your results, such as "which files
have the most hardcoded colors?". It only reads.

In Claude Code, after one full scan:

```sh
claude mcp add stile -e STILE_DB="$PWD/.stile/stile.db" -- npx --no-install stile mcp
```

## Settings

- Store: `STILE_STORE` if set: `clickhouse`, or a module exporting a store factory, as for `stile-ingest` (its store must implement `query`; give an absolute path). Otherwise ClickHouse if `CLICKHOUSE_URL` is set and `STILE_DB` is not, else the SQLite file at `STILE_DB` (default `.stile/stile.db`, must exist).
- Tools: `latest_scores`, `score_trend`, `findings`, `component_usage`, `dependency_versions`. The score tools also give each design system's share of component uses.
- Scoring: totals use the `scoring` of `stile.config.js` in the current folder, or of the file `STILE_CONFIG` names, as `stile report` does.

Most other clients take an entry like this, with your own path:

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
