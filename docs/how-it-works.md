---
description: The parts of a Stile scan, from reading files to sending results, and the words the docs use.
---

# How Stile works

```text
your files → loaders → rules → report + scores → reporters → terminal, file, database, server
             read      check     (plugins may add to it)      send

                        http reporter → stile-ingest → store (ClickHouse) → Grafana, MCP
```

`stile scan` runs the first line on your machine or in CI. The second is only for keeping results in one place
([server](server.md)); without it, the `store` reporter saves history in the project.

| Word | What it is |
| --- | --- |
| Scanner | The `stile` CLI: finds the files and runs the stages below |
| Loader | Reads one kind of file into data that rules understand, such as TypeScript or CSS |
| Rule | Checks that data. It reports findings (problems) and facts (what was used, such as a component) |
| Report | The result of one scan: findings, facts, counts and scores |
| Reporter | Sends the report somewhere. Also called an output or transport |
| Ingester | `stile-ingest`, a server that receives reports from the `http` reporter |
| Store | Where reports are kept and queried: SQLite locally, ClickHouse on the server |

## What you can add

A plugin here is code you write or install, then name in the config. Nothing in Stile needs to change.

| Type | Add one to | Name it in | Built in |
| --- | --- | --- | --- |
| Loader | read a new kind of file | `loaders` | `ts`, `css`, `manifest` |
| Rule | check something new | `rules` | `component-usage`, `tokens`, `pattern`, `dependency`, `structure`, `deprecated`, `a11y` |
| Plugin | run before and after a scan, or add to the report | `plugins` | none |
| Reporter | send results somewhere else | `reporters` | `terminal`, `json`, `store`, `http`, `s3`, `kafka` |
| Preset | share settings across projects | `extends` | `@stile/preset-react` |
| Store | keep server results in another database | `STILE_STORE` (environment variable) | ClickHouse |

"Plugin" also has the narrow meaning in the third row: a hook around the scan. [Extending](extending.md)
shows working code for these.
