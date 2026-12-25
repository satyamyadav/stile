# Getting started

Stile is not yet on npm. Build the package once, in the Stile repository (Node 22.13 or later):

```sh
npm install
npm run release:pack      # writes dist/release/stile-cli-0.1.0.tgz
```

Then, in your project:

```sh
npm i -D /path/to/stile/dist/release/stile-cli-0.1.0.tgz
npx --no-install stile init -d <design system package or folder>
npx --no-install stile scan
npx --no-install stile report      # writes stile-report.html
```

Keep `--no-install` until Stile is published: without it, `npx stile` can download an unrelated package of that name.

## The config

`stile init` writes `stile.config.js` with every setting and its default. The ones to check:

- `designSystem.packages`: package names (`"@acme/ui"`) or folders in the project (`"./src/components/ui"`).
- `include`: `src/` if the project has one, otherwise the folders that hold source files.
- `tokens`: a token file. Without one there is no token score.

The README lists all settings, rules and reporters.

## Where results go

| Reporter | Output |
|---|---|
| `terminal` | Printed findings and scores |
| `json` | `stile-report.json` |
| `store` | `.stile/stile.db` (SQLite), read by `stile report` and `stile-mcp` |
| `http` | An ingester, for dashboards across projects: see [server.md](server.md) |

Add `.stile/`, `stile-report.json` and `stile-report.html` to `.gitignore`.
