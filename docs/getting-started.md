# Getting started

In your project (Node 22.13 or later):

```sh
npm i -D @stile/cli
npx --no-install stile init -d <design system package or folder>
npx --no-install stile scan
npx --no-install stile report      # writes stile-report.html
```

`--no-install` makes `npx` run only what the project has installed. Without it, `npx stile` in a project that lacks `@stile/cli` can download an unrelated package of that name.

To run a build of this repository instead, see [local-testing.md](local-testing.md).

## The config

`stile init` writes `stile.config.js` with every setting and its default. The ones to check:

- `designSystem.packages`: package names (`"@acme/ui"`) or folders in the project (`"./src/components/ui"`).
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
