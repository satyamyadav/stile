---
description: See your scores over time on your own machine, without Docker.
---

# Local dashboard

Charts of every score over time, on your own machine and without Docker.

![Local dashboard with score charts for three demo projects](./images/dashboard.png)
*Three demo projects, with sample dates.*

```
project stores (--db) ─copied─> dashboard store <── http reporter (:3002)
                                  │          │
                      Shaper dashboards    MCP server
                          (:5454)         (:3002/mcp)
```

For one person on macOS or Linux (glibc 2.38 or later: Ubuntu 24.04, Debian 13). A team that shares results wants the [server](server.md); on Windows, use it or WSL.

```sh
npx --no-install stile dashboard     # in a project with the "store" reporter
```

It runs until Ctrl+C. Open http://127.0.0.1:5454, user `admin@stile.local`, password `SHAPER_ADMIN_PASSWORD` in
`~/.stile/dashboard/.env`.

## What it downloads

The dashboards are drawn by [Shaper](https://github.com/taleshape-com/shaper) (MPL-2.0), a third-party program that
is not part of Stile. The first start downloads its pinned release from GitHub (about 130 MB) into
`~/.stile/dashboard/bin` and checks its SHA-256. DuckDB, inside Shaper, also downloads its SQLite extension on the
first start, so that start needs a network connection.

## Options

| Option | Default | |
|---|---|---|
| `--db <file...>` | `./.stile/stile.db`, if it exists | Project stores to show |
| `--port <port>` | 5454 | Dashboards |
| `--mcp-port <port>` | 3002 | MCP server and ingester |
| `--dir <folder>` | `~/.stile/dashboard` | Store, passwords, Shaper and its files |

`STILE_SHAPER_PATH` runs a Shaper binary you already have, without the download or the check.

## Data

- `--db` stores are copied into `<dir>/stile.db` at start and every 30 seconds. They are only read.
- The store keeps what it was given, so scans stay after their project is left out of `--db`.
- A scan can also be sent with the `http` reporter:

  ```sh
  npx --no-install stile init --server http://127.0.0.1:3002
  export STILE_TOKEN=$(npx --no-install stile dashboard token)
  npx --no-install stile scan
  ```

## Charts

All are over time, from the latest scan of each project on each day, with a project filter: overall score,
adoption, token coverage, compliance, warnings, errors, findings by rule, adoption by design system and, for one package at a time, how many projects are on each version. The scores
are the ones stored in each report. "Findings by rule" adds up the latest scan of every chosen project so far, so
a project that was not scanned on a day still counts.

Charts show each project's newest scan, whatever its branch, so send or copy scans of your main branch only.

## MCP

A read-only server over the same store, with the [tools of `stile-mcp`](coding-agents.md). Totals across projects use
the `scoring` of `stile.config.js` in the folder you start `stile dashboard` in, if there is one.

```sh
claude mcp add --transport http stile http://127.0.0.1:3002/mcp
```

Stile calls no AI service; your own AI tool asks the server.

## Security

- Both ports listen on 127.0.0.1 only, without TLS. Do not expose them.
- `/mcp` has no token: any program on this machine can read the results. It refuses requests whose `Host` is not
  `127.0.0.1` or `localhost`, or that come from a web page of another origin.
- `/reports` needs the token.
- Shaper asks for the password. Editing, sharing and ingestion are off, and dashboard SQL may not call the DuckDB
  functions that read files.
- `.env` holds the token and the password. Shaper creates the user with that password on first start, so keep the
  file with the rest of the folder.
