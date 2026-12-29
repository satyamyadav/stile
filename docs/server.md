---
description: Collect results from many projects and follow them in Grafana, on your own server.
---

# Team server

One place for the results of all your projects, with Grafana dashboards. You run it on your own machine or server.

```
stile scan -> http reporter -> ingester (:3001) -> ClickHouse (:8123) <- Grafana (:3000)
```

One project on one machine does not need it: the `store` reporter and `stile report` are enough.

## Base setup

Needs Docker, installed and running.

```sh
npx --no-install stile server up
```

This creates passwords and a token, starts ClickHouse, the ingester and Grafana, and waits until they are healthy.
The first start downloads the images.

Grafana is at http://127.0.0.1:3000, user `admin`, password `GRAFANA_ADMIN_PASSWORD` in `~/.stile/server/.env`.
There are two dashboards, linked to each other:

- **Stile Design System**, for the people who look after the design system. All projects, or the ones you pick: how
  far the design system is used, which components get used most (yours and each project's own), where to help first,
  who is on which version, and which [deprecated components](how-to.md#retire-old-components) are still in use.
- **Stile App**, for the people who work on one project. How it compares with all projects, which components it
  uses, which folders, files, findings and deprecated components to fix, and its versions. If one app holds the work of several teams,
  set "folder depth" to compare its parts: 3 gives `src/features/billing`.

Each project's scores use that project's own `scoring`. The totals on "Stile Design System", and "All projects" on
"Stile App", average those stored scores, weighted by what each score counts. With the built-in formulas, or one project, this is the same number
`stile report` gives. With custom formulas and several projects it can differ, because Grafana cannot run them;
the MCP server can (see [coding tools](coding-agents.md)).

| Command | Does |
|---|---|
| `stile server up` | Creates settings on first use, then starts or updates the services |
| `stile server status` | Lists the containers |
| `stile server token` | Prints the token that projects send |
| `stile server down` | Stops the services and keeps the data |
| `stile server down --delete-data` | Also deletes stored scans and Grafana settings |

- Files are kept in `~/.stile/server`; change it with `--dir` or `STILE_HOME`. A server set up in another folder gets its own
  Docker containers and data. Folders set up with 0.1.x share those of the default server, so `down --delete-data` is
  refused for them when a default server exists.
- `down --delete-data` stops with an error if it finds no stored data to delete.
- Dashboards show each project's newest scan, whatever its branch. Send scans from your main branch only, for
  example by adding the `http` reporter in CI just there.
- Ports: set `STILE_INGEST_PORT`, `STILE_GRAFANA_PORT` or `STILE_CLICKHOUSE_PORT` before the first `up`,
  or edit `.env` there afterwards.
- `.env` holds the passwords the databases were created with. Keep it with the data.

## Connect a project

A new project:

```sh
npx --no-install stile init --server
```

An existing config: add to `reporters`:

```js
["http", { url: "http://127.0.0.1:3001", token: process.env.STILE_TOKEN, optional: true }],
```

Then scan with the token set:

```sh
export STILE_TOKEN=$(npx --no-install stile server token)
npx --no-install stile scan
```

`optional: true` lets the scan pass while the server is off. Each project needs its own `project` name.
Only scans made after this appear; earlier ones are not copied.

## A shared server

The base setup listens on `127.0.0.1` only and has no TLS. To share it, put a TLS proxy in front of the
ingester and Grafana, give projects the HTTPS address (`stile init --server https://stile.example.com`),
hand out the token through your CI's secret store, and back up the ClickHouse volume. Several tokens can be
given to the ingester, comma-separated, in `STILE_TOKENS`.

## Run the parts yourself

The files `stile server up` uses are in `node_modules/@stile/cli/infra`.

- ClickHouse schema: `clickhouse/init.sql` (the ingester also creates missing tables).
- Grafana datasource and dashboards: `grafana/`.
- ClickHouse and Grafana only: `docker compose -f docker-compose.yml up -d clickhouse grafana`, with
  `CLICKHOUSE_PASSWORD`, `GRAFANA_DB_PASSWORD` and `GRAFANA_ADMIN_PASSWORD` in an `.env` file next to it.
- Ingester: `stile-ingest`, configured by `STILE_TOKENS`, `CLICKHOUSE_URL`, `CLICKHOUSE_USER`,
  `CLICKHOUSE_PASSWORD`, `STILE_HOST`, `STILE_PORT` and `STILE_STORE`.

## Another database

Keep the ingester and give it your own store module:

```js
// my-store.js
module.exports = (env) => ({
  name: "postgres",
  apiVersion: 1,
  async save(report) { /* insert; ignore a report.scan.scanId you already have */ },
  async query(query) { /* "latest", "trend", "findings" and "facts": needed by stile-mcp */ },
});
```

```sh
STILE_STORE=/path/to/my-store.js STILE_TOKENS=<token> stile-ingest
STILE_STORE=/path/to/my-store.js stile-mcp
```

The factory receives the environment. The types `Store`, `Query` and `QueryResult` are in
`@stile/types`. The Grafana dashboards are written for ClickHouse.

## Your own ingest server

Point the `http` reporter at it. It must accept:

- `POST <url>/reports` with `Authorization: Bearer <token>`
- a gzipped JSON body (`Content-Encoding: gzip`), shaped as `Report` in the contracts
- the same `scanId` more than once, as the CLI retries

Answer 2xx. The CLI retries on 429 and 5xx and does not follow redirects.

For another protocol (such as a queue), write a reporter with a `send(report)` method and name it in `reporters`.
