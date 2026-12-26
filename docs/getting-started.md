---
description: Install Stile, scan your project and open your first report.
---

# Getting started

Your first scan takes a few commands. In your project (Node.js 22.13 or later):

```sh
npm i -D @stile/cli
npx --no-install stile init        # add -d <package or folder> to name the design system yourself
npx --no-install stile scan
npx --no-install stile report      # writes stile-report.html
```

Open `stile-report.html` to see your scores and the findings behind them. What the numbers mean: [scores](scores.md).

::: tip
`--no-install` makes `npx` run only what the project has installed. Without it, `npx stile` in a project that lacks `@stile/cli` can download an unrelated package of that name.
:::

## The config

`stile init` writes `stile.config.js` with every setting and its default. It also guesses your design system (a folder such as `components/ui`, or a known UI library) and creates `tokens.json`. Check what it guessed:

- `designSystem.packages`: package names (`"@acme/ui"`) or folders in the project (`"./src/components/ui"`). With several, the report shows each one's share of adoption.
- `include`: `src/` if the project has one, otherwise the folders that hold source files.
- `tokens`: a token file. Without one there is no token score: see [tokens](tokens.md).

All settings: [configuration](config.md). A complete config for your case: [setups](setups.md).

## Where results go

| Reporter | Output |
|---|---|
| `terminal` | Printed findings and scores |
| `json` | `stile-report.json` |
| `store` | `.stile/stile.db` (SQLite), read by `stile report` and `stile-mcp` |
| `http` | An ingester, for dashboards across projects: see [server](server.md) |

Add `.stile/`, `stile-report.json` and `stile-report.html` to `.gitignore`.

## Next

- [Use it with a coding agent](coding-agents.md), so new UI code follows your design system
- [Check pull requests](pull-requests.md)
- [See progress on a dashboard](dashboard.md)
