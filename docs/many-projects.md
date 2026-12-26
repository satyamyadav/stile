---
description: Compare design system adoption across all your projects, on a server you run.
---

# Many projects

See which teams use the design system, which need help, and how each one moves. Every project sends its scans to one
server, and Grafana shows them side by side.

![Stile Overview in Grafana with three demo projects](./images/grafana.png)
*Three demo projects, with sample dates.*

## Set it up

```sh
npx --no-install stile server up             # once: ClickHouse, ingester, Grafana
npx --no-install stile init --server         # in each project
export STILE_TOKEN=$(npx --no-install stile server token)
npx --no-install stile scan
```

Give each project its own `project` name. Share settings with a preset package
([extending](extending.md#share-settings-with-a-preset)). Sharing the server with a team: [server](server.md).
