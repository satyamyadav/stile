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

The `stile-live` mod keeps one row above the prompt, in any session started in a folder with `stile.config.js`. It
shows whether the UI files changed in this session have new values without a design token.

```text
● Stile  No UI changes yet  [ Check ] [ Scan project ]
● Stile  2 files changed, not checked  [ Check ] [ Scan project ]
● Stile  2 new values without a token in 2 files  [ Review ] [ Check again ]
● Stile  Clean: no new values without a token  [ Check again ] [ Details ]
```

The mark is green when clean, yellow when there are new values and red when the check failed. "Changed" means UI files
(`.tsx`, `.jsx`, `.css`, `.scss`) changed since the session began, by Claude, a script, a formatter or you. `edited
since` means the count is from before the last change.

**The pane.** **Review**, **Scan project** and **Details** open it.

- **Changes** lists the new values by file, with line numbers.
- **Project** shows the last project scan: the overall, adoption, tokens, compliance and custom [scores](scores.md), the
  errors and warnings, the files with the most findings and the first 50 findings. Nothing is saved or sent: run
  `stile scan` to save it and update your dashboard.

Install it at the Claude Code prompt, or update an installed one:

```text
/plugin install stile-live --marketplace satyamyadav/stile
```

```sh
claude plugin marketplace update stile && claude plugin update stile-live@stile   # then /reload-plugins
```

It needs Claude Code 2.1.287 or later in the terminal ([what mods need](https://code.claude.com/docs/en/plugins/mods/overview)),
`@stile/cli` 0.4.0 or later in your project, and git with at least one commit. **Scan project** needs a newer
`@stile/cli` than 0.4.0 (`npm i -D @stile/cli@latest`), and no git.

**Keys.** Press Ctrl+X then Tab to reach the row, Tab to move between buttons, Enter to press, and Esc to go back to
the prompt. In the terminal, press Ctrl+X Tab until the pane has the keys, then Esc closes it.

**What runs Stile.** The mod runs your project's Stile, and so your `stile.config.js`, only when you press **Check**,
**Check again**, **Scan project** or **Scan again**, or right after Claude runs `stile scan`, as the skill tells it to.
Only your press scans the whole project. With nothing changed in the session, **Check** looks at all uncommitted
changes and says so. The mod saves nothing, sends nothing and blocks nothing.

What it does not see:

- A change made outside Claude's tool calls, until the next one or the end of Claude's turn.
- Files git ignores, and files outside the folder where Claude was started. The config must be in that folder.
- A `stile scan` behind an npm script.

It counts your own edits during the session, and your earlier uncommitted lines in a file that changes again. After a
pull, merge or branch switch, other people's changes count too; `/clear` starts again. It shows decisions; it doesn't
prevent them.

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
