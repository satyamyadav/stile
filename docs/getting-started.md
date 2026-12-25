# Getting started

In your project (Node 22.13 or later):

```sh
npm i -D @stile/cli
npx --no-install stile init        # add -d <package or folder> to name the design system yourself
npx --no-install stile scan
npx --no-install stile report      # writes stile-report.html
```

`--no-install` makes `npx` run only what the project has installed. Without it, `npx stile` in a project that lacks `@stile/cli` can download an unrelated package of that name.

To run a build of this repository instead, see [local-testing.md](local-testing.md).

## The config

`stile init` writes `stile.config.js` with every setting and its default. It also guesses your design system (a folder such as `components/ui`, or a known UI library) and creates `tokens.json`. Check what it guessed:

- `designSystem.packages`: package names (`"@acme/ui"`) or folders in the project (`"./src/components/ui"`). With several, the report shows each one's share of adoption.
- `include`: `src/` if the project has one, otherwise the folders that hold source files.
- `tokens`: a token file. Without one there is no token score: see [tokens.md](tokens.md).

The README lists all settings, rules and reporters.

## Where results go

| Reporter | Output |
|---|---|
| `terminal` | Printed findings and scores |
| `json` | `stile-report.json` |
| `store` | `.stile/stile.db` (SQLite), read by `stile report` and `stile-mcp` |
| `http` | An ingester, for dashboards across projects: see [server.md](server.md) |

Add `.stile/`, `stile-report.json` and `stile-report.html` to `.gitignore`.
