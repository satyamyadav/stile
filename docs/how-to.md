---
description: Short answers for common config changes, and what to check when a result looks wrong.
---

# How to

Short answers about the config. Run commands as `npx --no-install stile ...`. Whole configs: [setups](setups.md).

## Say what your design system is

```js
designSystem: { packages: ["@acme/ui"] }                      // a package, subpaths included
designSystem: { packages: ["./src/components/ui"] }           // a folder of this repository
designSystem: { packages: ["@mui/material", "@mui/lab"] }     // a library; several are compared in the report
```

`init` guesses it; `-d` names it: `stile init -d @acme/ui @acme/icons`.

## Leave something out

```js
exclude: ["**/*.stories.tsx", "src/legacy/**"],                          // files
designSystem: { packages: ["@acme/ui"], ignore: ["next", "lucide-react"] }, // imports that are not UI
rules: { tokens: false },                                                // a rule
```

`exclude` adds to the preset's list. `designSystem.ignore` replaces the preset's list, so keep `react` and
`react-dom` in it.

## Set up tokens

`stile init` creates `tokens.json` from CSS variables, Tailwind, and MUI, Ant Design or Chakra themes. To write
or correct it, and to match other names your code uses (`$aliases`): [tokens](tokens.md). To scan stylesheets too:

```js
include: ["src/**/*.{ts,tsx,css,scss}"],
```

## Make it stricter or quieter

```js
rules: { tokens: { severity: "error" } },          // every finding of the rule
rules: { tokens: { severity: "info" } },           // costs no compliance; the token score still counts it
scoring: { penalties: { error: 1, warn: 0.1 } },   // how much a finding costs its file
```

## Fail a build

```sh
stile scan --fail-on error                      # any error
stile scan --changed origin/main --fail-on warn # only files changed since the branch left main
```

`--changed` saves and sends nothing.

## Change the scores

Weights, formulas and your own scores: [scores](scores.md#your-own-scores). Changing them changes the
`scoringVersion` in reports, so compare scans with the same one.

## Keep history and see it

| To | Do |
|---|---|
| Keep scans | `["store", { file: ".stile/stile.db" }]` in `reporters` |
| One HTML page | `stile report` |
| Charts on your machine | `stile dashboard` ([guide](dashboard.md)) |
| Charts for a team | `stile server up` ([guide](server.md)) |
| Ask an AI assistant | `stile mcp` ([guide](coding-agents.md)) |

## Track a dependency version

```js
rules: { dependency: { track: ["react", "@acme/ui"] } },
```

Design system packages are tracked without being listed.

## Ban something

```js
rules: { pattern: [{ id: "no-moment", import: "moment", message: "Use date-fns", severity: "error" }] },
```

`prop: "Box.sx"` and `text: "!important"` work the same way. File placement and names: the `structure` rule in
[rules](rules.md). Anything else: [write a rule](extending.md#write-a-rule).

## Flag plain tags your design system has a component for

```js
rules: { pattern: [{ id: "use-button", element: "button", severity: "info", message: "Use Button from @acme/ui" }] },
```

Old code can have many of these. Start with `severity: "info"` or `"warn"`, and use
[`stile scan --changed`](pull-requests.md) to see what your change touches. The design system's own files are skipped,
if `designSystem.packages` names it by [path](config.md#design-system-in-the-repository). Tags made without JSX (`styled.button`, `React.createElement("button")`) are not
seen, and attributes are not looked at: `<input type="checkbox">` counts as `input`.

## Retire old components

List the design system components you want gone, each with what to use instead:

```js
rules: { deprecated: { OldButton: "Use Button", "Menu.Legacy": "Use Menu.Item" } },
```

Every use left is a warning at its line, such as `OldButton is deprecated: Use Button`. A `severity` goes in the same
object as the names, with the whole list:

```js
rules: { deprecated: { OldButton: "Use Button", "Menu.Legacy": "Use Menu.Item", severity: "info" } },
```

A file that imports a listed component without using it as a tag, as for `as={OldButton}` or
`createElement(OldButton)`, gets one warning at the import.

**A prop or a value.** `Component[prop]` retires a prop, and `Component[prop=value]` one value of it:

```js
rules: { deprecated: { "Button[variant=link]": "Use Link", "Button[kind]": "Use variant" } },
```

Stile reports the line that writes it, such as `Button[variant=link] is deprecated: Use Link`. The component name must
match exactly: `Menu[x]` says nothing about `<Menu.Item>`. No quotes are needed around a value. A value can't contain `]`.

Sometimes the code doesn't show the value, as with `variant={variant}` or `{...props}`. Stile then reports
`Button[variant=link] may be used here: "variant" can't be read`, always as `info`. It isn't counted as a use and doesn't
lower compliance. Look at those lines before you remove the prop or value. To list both kinds, run
`npx --no-install stile scan --json`. These notes are findings too, so `--fail-on info` fails on them.

A component passed as a value, as with `as={Button}`, gets one such note in each file.

**One list for all apps.** Update the apps to Stile 0.4.0 first: an older version stops with
`Failed to load rule "deprecated"` ([why](extending.md#share-settings-with-a-preset)). Then put the list in a preset that your design system package or a shared package
exports, and name it in each app's `extends`. Before the list names a prop or value, update the apps to a Stile release
newer than 0.5.0: older versions reject it.

```js
// @acme/stile-preset
module.exports = { rules: { deprecated: { OldButton: "Use Button" } } };

// stile.config.js of an app
module.exports = {
  project: "web",
  extends: ["@stile/preset-react", "@acme/stile-preset"],
  designSystem: { packages: ["@acme/ui"] },
};
```

An app's own `deprecated` replaces the whole list. To add to it instead, spread the preset's:

```js
const acme = require("@acme/stile-preset");
// in the config
rules: { deprecated: { ...acme.rules.deprecated, OldCard: "Use Card" } },
```

**Follow the count down.** The dashboards of [`stile server`](server.md) show what is still in use, in how many
projects, and the uses by day, with places that can't be read in a column of their own. The findings lower compliance; set `severity: "info"` beside the names to see them
without that.

Before you remove a component that is at 0, check what the number leaves out:

- Only projects scanned with the list count.
- Files excluded from the scan are not seen: `@stile/preset-react` skips tests and stories.
- Uses inside the design system itself are not counted.
- Some ways of using a component are [not seen](rules.md#what-deprecated-does-not-see).

## When something looks wrong

| You see | Likely cause |
|---|---|
| `No files matched ...` | `include` does not cover your source folder |
| Adoption `n/a` | No `designSystem.packages`, or no components found |
| Adoption 0% | The names in `designSystem.packages` differ from how the code imports them |
| Tokens `n/a` | No `tokens` file in the config, or no style values found |
| `npx stile` runs something else | `@stile/cli` is not installed here; use `npx --no-install stile` |
| A rule reports too much | Check the token file and `exclude` first, then lower its `severity` |
