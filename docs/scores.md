---
description: How Stile calculates adoption, token use, compliance and the overall score, and how to add your own.
---

# Scores

A scan produces three scores, each from 0 to 1, or `null` when there is no data to score:

| Score | Formula | Default weight |
| --- | --- | --- |
| `adoption` | design system component uses / all component uses (`ignored` components are left out) | 0.5 |
| `tokens` | token values / (token values + hardcoded values) | 0.3 |
| `compliance` | 1 - penalty / checked files, never below 0 | 0.2 |

`overall` is the weighted average of the scores that are not `null`. It is `null` when both `adoption` and `tokens` are, so compliance alone gives no headline score. Each file's penalty sums its findings (`error` 1, `warn` 0.25), capped at 1; `info` findings do not count. Weights, penalties and formulas can be replaced in `scoring`.

## Your own scores

`scoring.custom` adds scores, such as one for accessibility. There are none unless you set them.

```js
scoring: {
  custom: {
    accessibility: { rules: ["a11y"] },
    // counts towards "overall" next to the built-in weights (0.5, 0.3, 0.2)
    migration: { rules: ["pattern"], weight: 0.2 },
  },
},
```

A custom score is like `compliance`, but counts only the findings of the rules named, which must be enabled. Its findings still count in `compliance` too. `formula: (counts) => ...` replaces the calculation; `counts` then holds only those findings. Scores appear in the terminal, the HTML report, MCP and both dashboards, over time. A total across projects weighs each project by the files it checked.
