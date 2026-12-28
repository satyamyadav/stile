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

## See it while Claude works (Claude Code)

The `stile-live` mod adds one row above the prompt about the UI files Claude edited. The row appears only once Claude
has edited a UI file, so right after installing you see nothing:

```text
Stile  2 new values without a token
```

The other rows are `2 UI files edited, not checked yet`, `no new values without a token`, either count with
`, edited since`, `check failed` and `needs @stile/cli 0.4.0 or later`. Install it at the Claude Code prompt:

```text
/plugin install stile-live --marketplace satyamyadav/stile
```

It needs Claude Code 2.1.287 or later in the terminal ([what mods need](https://code.claude.com/docs/en/plugins/mods/overview)),
and `@stile/cli` 0.4.0 or later in your project.

The count updates when Claude runs `stile scan`, as the skill tells it to. Right after that, the mod runs your project's
Stile, and so your `stile.config.js`, once more to read the result. It never does so on its own. It blocks nothing,
changes nothing and sends nothing.

What it does not see:

- Files changed by scripts, formatters or other shell commands.
- A `stile scan` behind an npm script.
- A config anywhere but the folder where Claude was started.

It counts your own uncommitted lines in a file Claude also edits. It shows decisions; it doesn't prevent them.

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
