---
description: Have Claude Code, Codex and other coding agents follow your design system and check their own changes.
---

# Coding agents

## Add the skill

In your project:

```sh
npx skills add satyamyadav/stile
```

[`skills`](https://github.com/vercel-labs/skills) is a third-party installer. It asks which coding tools you use
and puts the Stile skill where each one looks: `.claude/skills/stile/` for Claude Code, `.agents/skills/stile/` for Codex
and others.

The agent then reads your design system and tokens before writing UI code, checks its changes, and asks before
changing rules. If Stile is not set up in the project, it offers to set it up.

For a tool without skills, add the lines under "Check the changes just made" to its instructions file.

## Check the changes just made

```sh
npx --no-install stile scan --changed --fail-on warn         # uncommitted and new files
npx --no-install stile scan --changed main --fail-on warn    # everything since branching from main
```

`--changed` only prints: it saves and sends nothing, and its scores cover just those files.
It reports every finding in a changed file, including older ones. Use `--fail-on error` if that is too strict, or
[`--json`](pull-requests.md#read-the-result-in-a-script), which marks the findings on lines that were just added.

Add to the project's `CLAUDE.md` or `AGENTS.md`:

```md
After changing UI code, run `npx --no-install stile scan --changed --fail-on warn`
and fix the findings it reports.
```

## Ask about past results (MCP)

`latest_scores` and `score_trend` also give `systems`, each design system's share of component uses.

`stile-mcp` is a read-only MCP server with the tools `latest_scores`, `score_trend`, `findings`,
`component_usage` and `dependency_versions`. Run one full scan first, then, in Claude Code:

```sh
claude mcp add stile -e STILE_DB="$PWD/.stile/stile.db" -- npx --no-install stile mcp
```

Other stores:

| Set | Reads |
|---|---|
| `STILE_DB` | That SQLite file (default `.stile/stile.db`) |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | A server's ClickHouse |
| `STILE_CONFIG` | The config whose `scoring` is used for totals (default `stile.config.js` in the current folder) |
| `STILE_STORE` | `clickhouse`, or your own store module (absolute path) |
