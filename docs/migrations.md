---
description: Follow a library migration or a React upgrade across projects until it is done.
---

# Migrations and upgrades

Know how much is left to move, and which projects are behind.

## Set it up

Track which projects are on which version, and ban what you are moving away from:

```js
rules: {
  dependency: { track: ["react", "@acme/ui"] },
  pattern: [{ id: "old-button", import: "@acme/legacy-button", message: "Use Button from @acme/ui" }],
},
```

"Stile Design System" in Grafana and the [local dashboard](dashboard.md) chart versions over time. The count of `pattern` findings shows what is left to move.

To retire single components of a design system you keep, list them in the
[`deprecated`](how-to.md#retire-old-components) rule.

Give the migration a score of its own with `scoring.custom`: the whole config is in [setups](setups.md#a-migration-or-upgrade).
