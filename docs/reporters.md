---
description: Where Stile can send scan results, and the options of each reporter.
---

# Reporters

A reporter sends the result of a scan somewhere. Name as many as you like in `reporters`:

```js
reporters: [
  "terminal",
  ["store", { file: ".stile/stile.db" }],
  ["http", { url: "https://stile.example.com", token: process.env.STILE_TOKEN, branches: ["main"] }],
],
```

| Reporter | Options | Output |
| --- | --- | --- |
| `terminal` | `maxFindings` (default 50) | Prints findings and a summary. |
| `json` | `file` (default `stile-report.json`, relative to the project root) | Writes the full report as JSON. |
| `store` | `file` (default `.stile/stile.db`) | Saves the report to a local SQLite database, used by `stile report` and `stile-mcp`. |
| `http` | `url`, `token?`, `timeout` (30000 ms), `retries` (3), `backoff` (500 ms) | Posts the report to `<url>/reports` with `Authorization: Bearer <token>`. Runs last. |
| `s3` | `bucket`, `prefix` (`stile`), `region`, `endpoint`, `forcePathStyle`, `timeout` (30000 ms) | One JSON object per scan, `<prefix>/<project>/<day>/<scanId>.json`. Install `@aws-sdk/client-s3`; credentials as usual for AWS. |
| `kafka` | `brokers`, `topic`, `ssl`, `sasl` | One gzipped message per scan, keyed by project. Install `kafkajs`. |

Any reporter also takes `optional: true` (a failure does not fail the scan) and `branches: ["main"]` (send only
from these git branches).

Another destination: [write a reporter](extending.md#send-results-somewhere-else).
