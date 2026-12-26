# Changes

## Unreleased

- Documentation moved from the README to https://satyamyadav.github.io/stile/.

## 0.3.0

- **Removed:** the `servicenow` reporter. A config that names it no longer loads: delete that entry, or send
  scans with `http`, `kafka` or a reporter of your own.
- README: what Stile is for, how it works, and what is planned.
- The npm pages link to the repository, the website and the guides.

## 0.2.0

**You may see more warnings than with 0.1.1** on the same code: the `tokens` rule now follows variables to their
values and reads more forms. Scores can move with it.

- `stile dashboard`: local charts and an MCP server without Docker (macOS; Linux with glibc 2.38 or later).
- Tokens from MUI, Ant Design and Chakra themes written in JavaScript or TypeScript.
- Adoption per design system, and dependency versions across projects over time.
- Your own scores from chosen rules (`scoring.custom`), off unless set.
- Reporters: `servicenow` (preview: not yet tried on a real instance), `s3`, `kafka`. Any reporter takes `branches`.
- `stile mcp`, the same server as `stile-mcp`.
- Fixes for crashes and slowness on large files and long histories.
- Documentation: who it is for, ways to use it, and how to extend it.

Upgrading: a server picks up the new ClickHouse column on `stile server up`. A server folder set up with 0.1.x
keeps its containers and data.
