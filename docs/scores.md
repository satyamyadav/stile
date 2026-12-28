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

A custom score is like `compliance`, but counts only the findings of the rules named, which must be enabled. Its findings still count in `compliance` too. `formula: (counts) => ...` replaces the calculation; `counts` then holds only those findings.

With `checks: true` the score is instead the share of checks passed, for rules that record each place they checked. Of the built-in rules only [`a11y`](accessibility.md) does; with the others the score stays empty. It is `null` when nothing was checked, and cannot be combined with `formula`. Scores appear in the terminal, the HTML report, MCP and both dashboards, over time. A total across projects weighs each project by the files it checked.

## Built on the design system

A component of your own, such as a `CopyButton` around the design system's `Button`, counts as custom each time it is used. The `Button` inside it is counted once, where it is written. So that wrapping does not look like leaving the design system, the terminal and the HTML report show a second number next to adoption: the share of component uses that are components **built on the design system**.

A component is built on the design system when it uses it, and at most 30% of the components and controls inside it are custom:

- **From the design system:** its components, and your own components that are built on it.
- **Custom:** your other components, and plain `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>`, `<dialog>` and `<label>` tags.
- **Left out:** layout and text tags such as `<div>`, and components of other libraries.

This number is not part of any score, and the 30% cannot be changed, so that it means the same in every project. Read it together with the list of components: it also holds screens made mostly of design system components, and a component with one design system icon in a `<div>` counts too.
