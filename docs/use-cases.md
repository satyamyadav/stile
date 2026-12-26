# Ways to use Stile

Every setup starts the same way ([getting started](getting-started.md)):

```sh
npm i -D @stile/cli
npx --no-install stile init
```

| I want to | Needs | Go to |
|---|---|---|
| Check a project once | Nothing more | [Only the CLI](#only-the-cli) |
| Have a coding agent keep code compliant | Claude Code or similar | [With a coding agent](#with-a-coding-agent) |
| Stop new problems in pull requests | CI | [In CI](#in-ci) |
| See one small project improve | Nothing more | [One small project](#one-small-project) |
| Charts for myself | macOS or Linux | [A local dashboard](#a-local-dashboard) |
| Charts for a team, many projects | Docker | [Many projects](#many-projects) |
| Follow an upgrade or a migration | Any of the above | [Versions and migrations](#versions-and-migrations) |
| Track accessibility or another concern | A rule | [Your own concern](#your-own-concern) |
| Send results elsewhere | An account there | [Other destinations](#other-destinations) |

## Only the CLI

```sh
npx --no-install stile scan                      # findings and scores in the terminal, stile-report.json
npx --no-install stile scan --fail-on error      # exit 1 on errors
npx --no-install stile scan --changed            # only your uncommitted work
```

Nothing is installed or sent beyond the project. For no files at all, set `reporters: ["terminal"]`.

## With a coding agent

`npx skills add satyamyadav/stile` adds a skill for Claude Code and Codex ([details](coding-agents.md#add-the-skill)).
For another tool, add to its instructions file:

```md
After changing UI code, run `npx --no-install stile scan --changed --fail-on warn` and fix what it reports.
```

To let the agent ask about past results, run one full scan, then connect the MCP server:

```sh
claude mcp add stile -e STILE_DB="$PWD/.stile/stile.db" -- npx --no-install stile mcp
```

Then ask "what are our latest scores?" or "which files have the most hardcoded colors?". Other MCP clients take
the same command. Details: [coding tools](coding-agents.md).

## In CI

GitHub Actions, failing a pull request only for what it touched:

```yaml
on: pull_request
jobs:
  stile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 } # --changed needs the history
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npx --no-install stile scan --changed origin/${{ github.base_ref }} --fail-on error
```

To keep history, scan on the main branch too, and limit sending to it:

```js
reporters: ["terminal", ["http", { url: "https://stile.example.com", token: process.env.STILE_TOKEN, branches: ["main"] }]],
```

`branches` works on any reporter. The branch comes from git, or from `CI_COMMIT_BRANCH` (GitLab) or
`BRANCH_NAME` (Jenkins) when CI checks out a commit. A skipped reporter prints why.

## One small project

The `store` reporter, part of the config `stile init` writes, keeps every scan in `.stile/stile.db`:

```sh
npx --no-install stile scan        # as often as you like, or daily from a scheduler
npx --no-install stile report      # stile-report.html with the trend; no server needed
```

A daily scan with cron: `0 9 * * * cd /path/to/project && npx --no-install stile scan`.
In CI, a fresh machine starts with no history: keep the database between runs, or send scans to a server.

## A local dashboard

```sh
npx --no-install stile dashboard --db web/.stile/stile.db admin/.stile/stile.db
```

Charts and an MCP server for one person, without Docker: [dashboard](dashboard.md).

## Many projects

```sh
npx --no-install stile server up             # once: ClickHouse, ingester, Grafana
npx --no-install stile init --server         # in each project
export STILE_TOKEN=$(npx --no-install stile server token)
npx --no-install stile scan
```

Give each project its own `project` name. Share settings with a preset package
([extending](extending.md#share-settings-with-a-preset)). Sharing the server with a team: [server](server.md).

## Versions and migrations

Track which projects are on which version, and ban what you are moving away from:

```js
rules: {
  dependency: { track: ["react", "@acme/ui"] },
  pattern: [{ id: "old-button", import: "@acme/legacy-button", message: "Use Button from @acme/ui" }],
},
```

Both dashboards chart projects per version over time. The count of `pattern` findings shows what is left to move.

## Your own concern

Write or wrap a rule, then give it a score of its own. For accessibility, ESLint's `jsx-a11y` rules work as one
Stile rule. Install `eslint@8 eslint-plugin-jsx-a11y @typescript-eslint/parser`, save as `rules/a11y.js`:

```js
const { Linter } = require("eslint");
const plugin = require("eslint-plugin-jsx-a11y");

const linter = new Linter();
linter.defineParser("ts", require("@typescript-eslint/parser"));
for (const [name, rule] of Object.entries(plugin.rules)) linter.defineRule(`jsx-a11y/${name}`, rule);

module.exports = {
  name: "a11y",
  apiVersion: 1,
  accepts: ["ts-ast"],
  checks: true,
  run({ file, report }) {
    if (!/\.[jt]sx$/.test(file.path)) return;
    const config = { parser: "ts", parserOptions: { ecmaFeatures: { jsx: true } }, rules: plugin.configs.recommended.rules };
    for (const m of linter.verify(file.content, config, { filename: file.path })) {
      // ESLint also reports comments that name other plugins' rules
      if (!m.ruleId?.startsWith("jsx-a11y/")) continue;
      report({ message: `${m.message} (${m.ruleId})`, line: m.line, column: m.column });
    }
  },
};
```

```js
rules: { "./rules/a11y.js": {} },
scoring: { custom: { accessibility: { rules: ["a11y"] } } },
```

This reads code only: it finds a missing `alt`, not low contrast.

## Other destinations

Add a reporter; see the [reporters table](../README.md#reporters). [ServiceNow](servicenow.md) takes one record per
scan. `s3` stores one JSON object per scan, `kafka` sends one message:

```js
["s3", { bucket: "stile-scans", region: "eu-west-1" }],          // npm i -D @aws-sdk/client-s3
["kafka", { brokers: ["kafka:9092"], topic: "stile-scans" }],    // npm i -D kafkajs
```

For anything else, [write a reporter](extending.md#send-results-somewhere-else).
