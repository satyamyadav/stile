# What Stile is for

## The problem

A team builds a design system, then cannot say whether product code uses it, or whether that is getting better.
Code review and lint rules catch single lines. They don't show the direction across projects and months.

## Who it is for

**Main user: the person who owns a design system**, such as a design system engineer or a front-end platform
lead, in a company with React apps. They need to show progress and find where to help next.

| Also served | What they get |
|---|---|
| Developers | Findings before merging, in the terminal, in CI or through a coding agent |
| Engineering managers | The trend per project on a dashboard |
| AI coding agents | A check to run after changing UI code, and past results over MCP |

## What Stile does about it

It reads the code, without running it, and gives each scan three scores: how many components come from the
design system (adoption), how many style values come from tokens, and how well the rules are followed
(compliance). It keeps every scan, so each score has a history. Results stay on your machines unless you add
a reporter that sends them.

## Not for

- Teams without a design system. The `tokens`, `pattern` and `dependency` rules still work, but adoption means nothing.
- Code that is not JavaScript or TypeScript with JSX. Vue and Angular templates are not read.
- Checking the rendered page: contrast, layout, screen readers.
- Design files. Figma's own analytics covers those.

## Other tools

Checked from their public pages in December 2026; check again before relying on it.

| Tool | What it covers | Choose it when |
|---|---|---|
| [Scout](https://github.com/scoutui/scout) | Component, package and prop usage, migrations, trends; React, Vue, Angular; self-hosted | You need Vue or Angular, or prop usage |
| [Omlet](https://omlet.dev/) | React component and prop usage with a dashboard | You want prop analytics and an editor extension |
| [radius-tracker](https://github.com/rangle/radius-tracker) | React component usage reports from a CLI | You want adoption numbers only |
| ESLint, Stylelint | Single findings as you type | You don't need a measure over time |

Where Stile differs: it also measures token use and your own rules, scores can be your own, it runs from one CLI
with no server, and every stage can be replaced. Its limits next to them: React only, and no prop analytics.

## Not yet tested

The main user above is an assumption. It has not been checked with design system owners.
