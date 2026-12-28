---
description: Ways to use Stile, from one scan on your machine to dashboards for many projects.
---

# Ways to use Stile

Every setup starts the same way ([getting started](getting-started.md)):

```sh
npm i -D @stile/cli
npx --no-install stile init
```

| I want to | Needs | Go to |
|---|---|---|
| Check a project once | Nothing more | [Only the CLI](#only-the-cli) |
| Have a coding agent follow the design system | Claude Code or similar | [Coding agents](coding-agents.md) |
| Stop new problems in pull requests | CI | [Pull requests](pull-requests.md) |
| See one small project improve | Nothing more | [One small project](#one-small-project) |
| Charts for myself | macOS or Linux | [A local dashboard](#a-local-dashboard) |
| Charts for a team, many projects | Docker | [Many projects](many-projects.md) |
| Follow an upgrade or a migration | Any of the above | [Migrations](migrations.md) |
| Find icon-only controls with no name, or track another concern | The `a11y` rule, or your own | [Accessibility and others](accessibility.md) |
| Send results elsewhere | An account there | [Other destinations](#other-destinations) |

## Only the CLI

```sh
npx --no-install stile scan                      # findings and scores in the terminal, stile-report.json
npx --no-install stile scan --fail-on error      # exit 1 on errors
npx --no-install stile scan --changed            # only your uncommitted work
```

Nothing is installed or sent beyond the project. For no files at all, set `reporters: ["terminal"]`.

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

## Other destinations

Add a reporter; see the [reporters](reporters.md). `s3` stores one JSON object per scan, `kafka` sends one message:

```js
["s3", { bucket: "stile-scans", region: "eu-west-1" }],          // npm i -D @aws-sdk/client-s3
["kafka", { brokers: ["kafka:9092"], topic: "stile-scans" }],    // npm i -D kafkajs
```

For anything else, [write a reporter](extending.md#send-results-somewhere-else).
