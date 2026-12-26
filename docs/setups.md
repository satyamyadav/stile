# Setups

A complete config for each common case. Copy the one closest to yours to `stile.config.js`, change the names,
and check it with `npx --no-install stile validate`. A test scans with each of them.
`stile init` writes a config with every setting, if you would rather start there.

| Your case | Config | Then run |
|---|---|---|
| Try it, keep nothing | [cli-only](examples/setups/cli-only.config.js) | `stile scan` |
| A coding agent | [coding-agent](examples/setups/coding-agent.config.js) | `stile scan --changed --fail-on warn` |
| One project, with history | [small-project](examples/setups/small-project.config.js) | `stile scan`, then `stile report` or `stile dashboard` |
| Design system inside the repository (shadcn) | [in-repo-design-system](examples/setups/in-repo-design-system.config.js) | `stile scan` |
| Monorepo | [monorepo](examples/setups/monorepo.config.js) | `stile scan` at the root |
| A team, many projects | [team-project](examples/setups/team-project.config.js) and [shared-preset.js](examples/setups/shared-preset.js) | `stile server up` once, then `stile scan` in each |
| Block problems in pull requests | [pull-request-gate](examples/setups/pull-request-gate.config.js) | `stile scan --changed origin/main --fail-on error` |
| A library migration or upgrade | [migration](examples/setups/migration.config.js) | `stile scan` regularly |

Run each command as `npx --no-install stile ...`. The steps around these configs (CI file, agent instructions,
server) are in [ways to use it](use-cases.md).

`monorepo` gives one score. For a score per app, put a config in each app with its own `project` name, and
point `designSystem.packages` at the shared package (`"../../packages/ui"` or its name).
