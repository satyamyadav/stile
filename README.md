# Stile

**Is your design system actually being used?**

You built components and tokens. Stile shows how much of your product code uses them, where it doesn't, and
whether that is getting better. It reads your code without running it, and your app code stays as it is.

- **One number to track, three to act on.** Adoption (components from your design system), tokens (style values
  from your tokens) and compliance (your rules), from 0 to 1.
- **Findings you can fix.** The file, the line and, where one matches, the token to use.
- **Progress over time.** Each saved scan adds to the history: an HTML report, local charts, or a team dashboard.
- **Built for AI coding agents.** A skill has Claude Code, Codex and others check UI code as they write it, and
  ask before inventing a color or size.
- **Yours to shape.** Add your own rules, scores and destinations without changing Stile.
- **Local by default.** No account and no server needed. Results are sent only where you configure.

For teams with a React design system, or one built on a UI library such as MUI, Ant Design, Chakra or
shadcn/ui. [Who it is for and how it compares](https://satyamyadav.github.io/stile/positioning).

## Quick start

Requires Node.js 22.13 or later.

```sh
npm install -D @stile/cli
npx --no-install stile init        # creates stile.config.js, and tokens.json if it finds tokens
npx --no-install stile scan        # findings and scores
npx --no-install stile report      # stile-report.html, with the trend
```

`init` guesses your design system and tokens, so check the config before you trust the scores. See a
[live report](https://satyamyadav.github.io/stile/example) first, or read [getting started](https://satyamyadav.github.io/stile/getting-started).

## Use it from a coding agent

```sh
npx skills add satyamyadav/stile
```

Adds a skill for Claude Code, Codex and others, so that they check UI code as they write it
([details](https://satyamyadav.github.io/stile/coding-agents)).

## Documentation

Everything is at **[satyamyadav.github.io/stile](https://satyamyadav.github.io/stile/)**.

| To | Read |
| --- | --- |
| Set it up | [Getting started](https://satyamyadav.github.io/stile/getting-started), [setups](https://satyamyadav.github.io/stile/setups), [tokens](https://satyamyadav.github.io/stile/tokens) |
| Use it in your team | [Pull requests](https://satyamyadav.github.io/stile/pull-requests), [many projects](https://satyamyadav.github.io/stile/many-projects), [migrations](https://satyamyadav.github.io/stile/migrations) |
| See progress | [Local dashboard](https://satyamyadav.github.io/stile/dashboard), [team server](https://satyamyadav.github.io/stile/server), [MCP server](https://satyamyadav.github.io/stile/mcp) |
| Look something up | [Commands](https://satyamyadav.github.io/stile/commands), [configuration](https://satyamyadav.github.io/stile/config), [scores](https://satyamyadav.github.io/stile/scores), [rules](https://satyamyadav.github.io/stile/rules), [reporters](https://satyamyadav.github.io/stile/reporters) |
| Add your own | [How it works](https://satyamyadav.github.io/stile/how-it-works), [extending](https://satyamyadav.github.io/stile/extending), [roadmap](https://satyamyadav.github.io/stile/roadmap) |

## Development

```sh
npm install
npm run build       # type-check the sources
npm run test
npm run lint
npm run typecheck   # sources and tests
npm run release:pack                       # pack the CLI and types into dist/release
```

Try a local build in another project: [docs/local-testing.md](docs/local-testing.md). The website is built from `docs/`:

```sh
cd docs && npm install && npm run dev      # then open the address it prints
npm run build                              # also checks every link
```
