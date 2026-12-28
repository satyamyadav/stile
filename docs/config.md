---
description: Every setting of stile.config.js, with examples.
---

# Configuration

`stile init` writes this file with every setting and its default. For a complete one that fits your case, see [setups](setups.md).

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
| `loaders` | `{ test: RegExp, use }` entries. Defaults: `ts` for JavaScript and TypeScript, `css` for stylesheets, `manifest` for `package.json`. |
| `rules` | Rule name to options; `false` disables. Names are [built-in rules](rules.md), module paths or packages. |
| `plugins` | Names or `[name, options]`; hooks `beforeScan` and `afterScan`. |
| `reporters` | Names or `[name, options]`. Default `["terminal", "json"]`. See [reporters](reporters.md). |
| `scoring` | `{ weights, penalties, formulas, custom }`: see [scores](scores.md). |

Your settings override presets; `rules`, `designSystem` and `scoring` merge by key. `reporters` replaces the preset's
whole list; `stile scan` and `stile validate` name the ones left out.

## Design system in the repository

An entry of `designSystem.packages` that is a path (`"./src/ui"`, or any file or folder that exists relative to the config, such as `"src/components/ui"`) marks that code as the design system:

- Imports of it count, however they are written: relative, through a `paths` alias or `baseUrl` of `tsconfig.json` or `jsconfig.json` (with `extends`), or through a local barrel that re-exports it.
- Its own files record no component uses, and the plain tags the `pattern` rule bans with `element` are allowed there.
- A path that starts with `./` or `../` and does not exist is an error.

Aliases are read from the `tsconfig.json` or `jsconfig.json` in the config's folder and in the folders leading to each `include` glob and design system path. Wildcards may be partial (`"@app*"`).

The repository's own packages are resolved the same way, from their manifests only: workspace packages (also when the config sits below the workspace root) and any package among the scanned folders, by `name`, `exports` and `#` `imports`. Where `exports` names several files, those under a condition containing `source` come first and build output last; without a match, the path inside the package or its `src` folder is tried. An alias written literally, such as `packages: ["@/components/ui"]`, matches imports spelled that way only, and the folder's own files are still counted.

## How components are classed

A component made with `styled(X)`, `memo(X)` or `observer(X)` has the category of `X`, and so does another name for it: `const Item = Form.Item` or `const { Title } = Typography`, also when exported from a local file. React contexts used as tags (`createContext()` results, and names ending in `Context`) and `Provider` and `Consumer` are ignored.

## Monorepos

`dependency` also reads the `package.json` of each workspace listed in the root `package.json` `workspaces` field or `pnpm-workspace.yaml`.

## Token file

JSON with the groups `color`, `spacing`, `fontSize` and `radius`. Groups may nest; each leaf is `{ "$value": "..." }`, for example `"primary": { "$value": "#0055ff" }` under `color`. Other top-level groups are an error. How to write one, and how code is matched to it: [tokens](tokens.md).
