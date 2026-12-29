---
description: Add your own rules, loaders, reporters, presets and stores, with working code for each.
---

# Extending Stile

From the smallest change to the largest. Use the first level that does the job.

| Level | You write | For |
|---|---|---|
| 1 | Config | [Turn rules on, change severity and scores](#change-the-config) |
| 2 | Config | [Ban imports, props, text or plain tags; place and name files](#rules-without-code) |
| 3 | A rule | [Check anything in the code](#write-a-rule) |
| 4 | A loader | [Read a new kind of file](#read-other-files) |
| 5 | A preset | [Share settings across projects](#share-settings-with-a-preset) |
| 6 | A plugin | [Add to each report](#add-to-the-report) |
| 7 | A reporter | [Send results somewhere else](#send-results-somewhere-else) |
| 8 | A store or server | [Keep results in your own database](#your-own-database-or-server) |
| 9 | Queries | [Your own charts and AI tools](#dashboards-and-ai-tools) |

The code below is tested with every release.
Names in `rules`, `plugins`, `reporters`, `extends` and `loaders` are built-ins, paths (starting with `./`) or
packages installed in the project. Modules are CommonJS; in a project with `"type": "module"`, name them `.cjs`.
Each rule, loader, plugin and reporter states `apiVersion: 1`. The types are in
the `@stile/types` package.

Extensions and the config are code that runs on your machine and in CI. Read what you install.

## Change the config

```js
rules: {
  tokens: { severity: "error" },      // fail harder
  "component-usage": {},
  dependency: false,                  // off
},
scoring: {
  weights: { adoption: 0.6, tokens: 0.2, compliance: 0.2 },
  penalties: { error: 1, warn: 0.1 },
  formulas: { adoption: (c) => (c.dsUses + c.customUses ? c.dsUses / (c.dsUses + c.customUses) : null) },
  custom: { markup: { rules: ["no-inline-style"], weight: 0 } },
},
```

Custom scores are described in the [scores](scores.md#your-own-scores). All settings: [configuration](config.md).

## Rules without code

```js
rules: {
  pattern: [
    { id: "no-moment", import: "moment", message: "Use date-fns", severity: "error" },
    { id: "no-sx", prop: "Box.sx" },
    { id: "no-important", text: "!important" },
  ],
  structure: { rules: [{ id: "hooks", files: "**/use*.ts", mustBeIn: "src/hooks" }] },
},
```

## Write a rule

A rule reports findings (problems) and facts (things to count). `checks: true` makes its files count towards
`compliance`. This one walks the syntax tree:

```js
// A rule on the TypeScript syntax tree
const { createRequire } = require("module");
// Stile's own TypeScript, which made the tree: node kinds have other numbers in other versions
const ts = createRequire(require.resolve("@stile/cli/package.json"))("typescript");

module.exports = {
  name: "no-inline-style",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true, // its files count towards compliance
  run({ input, report }) {
    const source = input.data;
    const visit = (node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(source) === "style") {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        report({ message: "Inline style", line: line + 1, column: character + 1 });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  },
};
```

```js
rules: { "./rules/no-inline-style.js": {} },
```

`run(context, options)` gets:

| `context.` | Is |
|---|---|
| `file` | `path`, `absolutePath`, `content` |
| `input` | What the loader returned: `kind` (`ts-ast`, `css`, `manifest` or yours) and `data` |
| `designSystem` | Packages, paths and tokens from the config |
| `report(finding)` | `message`, and optionally `severity`, `line`, `column`. `unclear: true` says the rule could not read something: the finding is always `info` |
| `fact(fact)` | `kind`, `name`, and optionally `value`, `count`, `data` |
| `share(key, value)`, `use(key)` | Pass data to later rules on the same file; list the earlier rule in `after` |

A rule that uses `typescript` must load Stile's copy, as above. With the project's own version it can crash, or find
nothing without an error.

`validate(options)` returns problems with the options. `files` adds globs outside `include`.

## Read other files

A loader turns a file into data for rules that `accept` its kind.

```js
// A loader reads a new kind of file for your rules
module.exports = {
  name: "json",
  apiVersion: 1,
  load(file) {
    try {
      return { kind: "json", data: JSON.parse(file.content) };
    } catch (error) {
      error.name = "ParseError"; // the scan reports the file and goes on
      throw error;
    }
  },
};
```

```js
loaders: [{ test: /\.i18n\.json$/, use: "./loaders/json.js" }],   // tried before the built-in ones
rules: { "./rules/empty-translation.js": {} },
```

The files must match `include`. The rule reads what the loader returned:

```js
// A rule for what the loader above returns
module.exports = {
  name: "empty-translation",
  apiVersion: 1,
  accepts: ["json"],
  checks: true,
  run({ input, report }) {
    for (const [key, text] of Object.entries(input.data)) {
      if (!text) report({ message: `No text for "${key}"` });
    }
  },
};
```

If a loader changes positions (a `.vue` or `.mdx` compiler), return a `sourceMap` so findings point at the original.

## Share settings with a preset

A preset is part of a config. Keep it in the repository, or publish it (`@acme/stile-preset`) so every project
starts from the same design system, rules and scoring.

```js
// A preset: settings your projects share. Publish it as a package, or keep it in the repository
module.exports = {
  designSystem: { packages: ["@acme/ui"] },
  rules: {
    "component-usage": {},
    tokens: {},
    pattern: [{ id: "no-moment", import: "moment", message: "Use date-fns", severity: "error" }],
  },
};
```

```js
module.exports = { project: "web", extends: ["@stile/preset-react", "@acme/stile-preset"] };
```

Your own settings override the preset; `rules`, `designSystem` and `scoring` merge by key. A project that lists
`reporters` replaces the preset's whole list: leave `reporters` out to use the preset's. `stile init` writes a list, so
delete it. `stile scan` and `stile validate` name the preset reporters that are left out, and the preset rules that
your config sets to `false`.

**Update the apps before the preset.** An app on an older version of Stile stops when its shared preset has something
new in 0.4.0: the `deprecated` or `a11y` rule, `checks: true` in a score, or `element` in `pattern`.

## Add to the report

A plugin runs before and after the scan.

```js
// A plugin runs before and after a scan, and may add to the report
module.exports = ({ name }) => ({
  name: "team",
  apiVersion: 1,
  afterScan(run, report) {
    report.facts.push({ rule: "team", kind: "owner", name, file: "package.json", count: 1 });
  },
});
```

```js
plugins: [["./plugins/team.js", { name: "web" }]],
```

## Send results somewhere else

```js
// A reporter sends the report somewhere: here, a short summary to a webhook
module.exports = ({ url }) => ({
  name: "webhook",
  apiVersion: 1,
  remote: true, // runs after the local reporters
  async send({ scan, scores, counts }) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project: scan.project, scores, errors: counts.errors }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`webhook answered ${response.status}`);
  },
});
```

```js
reporters: ["terminal", ["./reporters/webhook.js", { url: process.env.WEBHOOK_URL, branches: ["main"] }]],
```

A reporter that throws makes `stile scan` exit 1, unless its options have `optional: true`. Never put a secret
in the config file; read it from the environment.

## Your own database or server

A store saves reports and answers queries. This one is a sample for small histories, as it reads its whole file
each time; `runQuery` from `@stile/types` does the
adding up, so a database store can start the same way and move work into SQL later.
Install it next to the CLI: `npm i -D @stile/types`.

```js
// A store for stile-ingest and stile-mcp (STILE_STORE): one report per line of a file
const fs = require("fs");
const { runQuery } = require("@stile/types");

module.exports = (env) => {
  const file = env.MY_STORE_FILE || "stile-scans.jsonl";
  const read = () =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf-8").split("\n").filter(Boolean).map(JSON.parse) : [];
  return {
    name: "jsonl",
    apiVersion: 1,
    async save(report) {
      // The same scan can arrive twice
      if (!read().some((r) => r.scan.scanId === report.scan.scanId)) fs.appendFileSync(file, `${JSON.stringify(report)}\n`);
    },
    async query(query) {
      return runQuery(read(), query);
    },
  };
};
```

```sh
STILE_STORE=/abs/path/my-store.js STILE_TOKENS=<token> npx --no-install stile-ingest   # receives http reporters
STILE_STORE=/abs/path/my-store.js npx --no-install stile mcp                           # answers AI tools
```

Writing the server itself instead: [what it must accept](server.md#your-own-ingest-server).

## Dashboards and AI tools

- **Grafana** (`stile server up`): add your own dashboards in Grafana. The data is in `stile.stile_scans`,
  `stile.stile_findings` and `stile.stile_facts`. For example, each project's newest adoption:

  ```sql
  SELECT project, argMax(adoption, timestamp) FROM stile.stile_scans FINAL GROUP BY project
  ```

- **Local dashboard**: `stile dashboard` has a fixed set of charts.
- **AI tools**: `stile mcp` answers from any store above.
- **Anything else**: `stile-report.json` holds the whole report.
