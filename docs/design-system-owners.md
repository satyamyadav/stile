---
description: Show how far your design system has spread, and find where to help next.
---

# Design system owners

You ship components and tokens. Then someone asks whether anyone uses them. Stile answers with numbers from the code.

## What you can answer

| Question | Where Stile shows it |
|---|---|
| How much of the product uses our components? | The adoption score, per project |
| Is it getting better? | Every score over time, in the report and on the dashboards |
| Which values do people type by hand? | The findings of the `tokens` rule, by file and line |
| Which projects are on an old version? | The `dependency` rule, on the dashboards |
| Where are plain tags used instead of our components? | The `pattern` rule: see [how to flag them](how-to.md#flag-plain-tags-your-design-system-has-a-component-for) |
| Which old components are still used, and where? | The `deprecated` rule: see [retire old components](how-to.md#retire-old-components) |
| Do our icon-only controls have a name? | The `a11y` rule: see [accessibility](accessibility.md) |
| Is the old library gone yet? | The `pattern` rule: see [migrations](migrations.md) |

## Start with one project

1. [Scan it](getting-started.md) and check that `designSystem.packages` names your components.
2. Connect your [tokens](tokens.md). Without them there is no token score.
3. Read the findings with the team that owns the code. Leave out what is not UI with `designSystem.ignore`.
4. Scan on a schedule or on your main branch, so that the history builds up.

Then [add more projects](many-projects.md), or have [pull requests](pull-requests.md) and [coding agents](coding-agents.md)
keep new code in line.

## Read the numbers fairly

- Adoption compares components. Plain HTML tags such as `<button>` are not counted. To find them, ban them with the
  [`pattern`](rules.md) rule.
- Your own wrappers count as custom in adoption. The share of uses
  [built on the design system](scores.md#built-on-the-design-system) is shown next to it.
- A low token score can mean missing tokens. Findings that say `no token has this value` show which ones people needed.
- Changing weights or formulas changes the scores. Compare scans made with the same settings.
