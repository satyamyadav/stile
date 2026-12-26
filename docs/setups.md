---
description: A complete, tested config for each common case.
---

# Setups

A complete config for each common case. Copy the one closest to yours to `stile.config.js`, change the names,
and check it with `npx --no-install stile validate`. These configs are tested with every release.
`stile init` writes a config with every setting, if you would rather start there.

Run each command as `npx --no-install stile ...`. The steps around these configs, such as the CI file, are in
[ways to use it](use-cases.md).

## Try it, keep nothing

Run it with `stile scan`.

<<< ./examples/setups/cli-only.config.js

## A coding agent

Run it with `stile scan --changed --fail-on warn`.

<<< ./examples/setups/coding-agent.config.js

## One project, with history

Run it with `stile scan`, then `stile report` or `stile dashboard`.

<<< ./examples/setups/small-project.config.js

## Design system inside the repository

Run it with `stile scan`.

<<< ./examples/setups/in-repo-design-system.config.js

## Monorepo

Run it with `stile scan` at the root.

<<< ./examples/setups/monorepo.config.js

This gives one score. For a score per app, put a config in each app with its own `project` name, and
point `designSystem.packages` at the shared package (`"../../packages/ui"` or its name).

## A team, many projects

Run it with `stile server up` once, then `stile scan` in each.

<<< ./examples/setups/team-project.config.js

`shared-preset.js`, which every project of the team uses:

<<< ./examples/setups/shared-preset.js

## Block problems in pull requests

Run it with `stile scan --changed origin/main --fail-on error`.

<<< ./examples/setups/pull-request-gate.config.js

## A migration or upgrade

Run it with `stile scan` regularly.

<<< ./examples/setups/migration.config.js
