---
name: stile
description: Keep UI code on the project's design system while building. Use when creating or changing React components, styles, colors, spacing or class names, when reviewing UI changes, or when asked about design system adoption, hardcoded values or Stile.
---

# Building with the design system

[Stile](https://github.com/satyamyadav/stile) reads this project's code, without running it, and reports
components and style values that bypass the design system. Run it with `npx --no-install stile`, never plain
`npx stile`, which can download an unrelated package.

## Before writing UI code

1. Read `stile.config.js`: `designSystem.packages` is where components must come from, `tokens` names the token
   file, `rules.pattern` lists what is banned.
2. Read the token file, and look at what the design system exports before writing a new component.

No `stile.config.js`? Offer to set Stile up, and wait for a yes, since it adds a dependency and files:

```sh
npm i -D @stile/cli
npx --no-install stile init
```

Then check `designSystem.packages` with the user: `init` guesses it. Add `.stile/` and `stile-report.*` to
`.gitignore`.

## While writing

- Import components from the design system. Build your own only when it has none that fits, and say so.
- Use tokens for color, spacing, font size and radius, not literal values.
- A value with no token is a design decision: ask the user. Don't invent a token.

## After changing UI code

```sh
npx --no-install stile scan --changed --fail-on warn
```

It checks files with uncommitted and new changes, only prints, and exits 1 on a finding. Without git, drop
`--changed`.

- Fix what your change caused, then run it again.
- It reports every finding in a changed file, including older ones. Mention those; don't fix them unasked.
- `use token <name>`: use that token. `no token has this value`: ask.
- Never pass a scan by editing `stile.config.js`, the token file or the rules, or by excluding files. If a finding
  looks wrong, say so and let the user decide.

End by saying what was checked and what is left.

## Questions about progress

`npx --no-install stile scan` runs the whole project and keeps the result; `npx --no-install stile report` writes
`stile-report.html` with the trend. If the `stile` MCP server is connected, use its tools (`latest_scores`,
`score_trend`, `findings`, `component_usage`, `dependency_versions`). To connect it in Claude Code:

```sh
claude mcp add stile -e STILE_DB="$PWD/.stile/stile.db" -- npx --no-install stile-mcp
```

A scan with `--changed` covers only those files, so never quote its scores as the project's.
