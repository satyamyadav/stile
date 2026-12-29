# Changes

## Unreleased

- `deprecated` can also name a prop or a value, such as `"Button[kind]"` or `"Button[variant=link]"`. Where the code
  doesn't show the value, Stile says so as `info` and doesn't count it as a use:
  [how to use it](https://satyamyadav.github.io/stile/how-to#retire-old-components). Update apps before a shared preset
  uses the new form, since older versions reject it. The Grafana panels need the new dashboard files.
- Component lists show the design system's own name for a `memo`, `styled` or renamed component, such as `Button` instead
  of `MemoButton`. Scores don't change, but the counts of such components move to that name.
- `stile server down --delete-data` finds a server started with `STILE_COMPOSE_PROJECT`, and says so when there was nothing
  to delete.

## 0.5.0

- `stile-live` 0.3.0: a clearer row with a coloured mark, a pane that lists new values by file, and a **Scan project**
  button that shows the project's scores (it needs `@stile/cli` 0.5.0; the other buttons work with 0.4.0):
  [how to use and update it](https://satyamyadav.github.io/stile/coding-agents#see-it-while-claude-works-claude-code).
- `stile scan --json` now works without `--changed`: it prints a scan of the whole project, with scores, and saves and
  sends nothing.
- `stile-live` 0.2.0 fixed the row not appearing when Claude changes files with shell commands: it asks git what changed.
  The row is now always there in a project with a `stile.config.js`.

## 0.4.0

- New `stile-live` mod for Claude Code: a row above the prompt with the new values that have no token in the UI files
  Claude edited: [how to use it](https://satyamyadav.github.io/stile/coding-agents#see-it-while-claude-works-claude-code).
- New `a11y` rule: list your icon-only controls, and Stile reports those with no accessible name, as `info`:
  [how to use it](https://satyamyadav.github.io/stile/accessibility). A custom score with `checks: true` shows the share
  that have one. Off unless you list components. If you copied the earlier ESLint example, rename its rule from `a11y`
  to `jsx-a11y`.
- New `deprecated` rule: list old design system components and what to use instead, and Stile reports every use left.
  Both Grafana dashboards show what is still in use:
  [how to use it](https://satyamyadav.github.io/stile/how-to#retire-old-components). Off unless you list components.
- `stile init` writes `pattern`, `deprecated` and `structure` as commented examples instead of `false`, which switched
  off the rules of a shared preset. In a config you already have, delete `pattern: false` and `structure: false` to get
  those rules from a shared preset; `stile scan` and `stile validate` now name the preset rules your config turns off.
- The `pattern` rule can ban a plain HTML tag your design system has a component for, such as `element: "button"`:
  [how to use it](https://satyamyadav.github.io/stile/how-to#flag-plain-tags-your-design-system-has-a-component-for).
- `stile scan --changed --json` prints the findings as JSON and marks those on lines that were added, so a script, CI step
  or coding agent can tell new problems from older ones:
  [how to use it](https://satyamyadav.github.io/stile/pull-requests#read-the-result-in-a-script).
- The Grafana dashboards are arranged by reader: "Stile Design System" (was "Stile Overview") for the whole picture,
  and "Stile App" (was "Stile Details") for one project at a time. Their addresses stay the same, but pick the
  project again in saved links to "Stile App". Run `stile server up` after updating. New: one trend line for all
  selected projects, and scores per folder for apps shared by several teams.
- The terminal and the HTML report show how many component uses are your own components
  [built on the design system](https://satyamyadav.github.io/stile/scores#built-on-the-design-system), and list them.
  Scores do not change. In Grafana, a project shows 0% here until it is scanned again with this version.
- A component made with `memo(X)` or `observer(X)` has the category of `X`. Before, `memo(Button)` counted as custom, even
  when `Button` came from the design system. Adoption can change on the same code, most visibly in small projects.

## 0.3.1

- `stile validate` fails while `designSystem.packages` still has the placeholder that `stile init` writes.
- `stile scan` and `stile validate` say which reporters of a preset are not used because the project lists its own.
- The example rule in the guide to extending Stile uses Stile's own TypeScript. If you copied it, copy its first
  lines again: with another TypeScript version in the project it crashed or found nothing.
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
