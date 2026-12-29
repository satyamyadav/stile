# Stile - Completed Tasks

## Phase 1: Core Architecture Refinement

✅ **All Phase 1 tasks completed!**

### Task 1.1: Enhance `StileConfig` type to support inline export configuration
- **Status**: Completed
- **Completed**: 2025-01-27
- **File**: `packages/types/src/index.ts`

### Task 1.2: Update Core engine to support export integration
- **Status**: Completed
- **Completed**: 2025-01-27
- **File**: `packages/core/src/index.ts`

### Task 1.3: Standardize plugin interface and context
- **Status**: Completed
- **Completed**: 2025-01-27
- **File**: `packages/types/src/index.ts`

### Task 1.4: Improve plugin resolution and error handling
- **Status**: Completed
- **Completed**: 2025-01-27
- **File**: `packages/core/src/index.ts`

---

## Build step 0 (TRD 2.0)

### Task 0.1: Stop the token leak
- **Status**: Completed
- **Completed**: 2026-12-25
- **Files**: `packages/exporter/src/index.ts`
- **Tests**: `packages/examples/src/e2e/cli-token-leak.e2e.spec.ts`

### Task 0.2: Honour config `rootDir`
- **Status**: Completed
- **Completed**: 2026-12-25
- **Files**: `packages/cli/src/index.ts`, `packages/core/src/index.ts`, `packages/types/src/index.ts`

### Task 0.3: Report export status truthfully
- **Status**: Completed
- **Completed**: 2026-12-25
- **Files**: `packages/cli/src/index.ts`, `packages/core/src/index.ts`
- **Tests**: `packages/examples/src/e2e/cli-rootdir-export.e2e.spec.ts`

### Task 0.4: Get CI green
- **Status**: Completed
- **Completed**: 2026-12-25
- **Files**: `.eslintrc.json`, `nx.json`, `package.json`, `packages/examples/tsconfig.spec.json`
- **Note**: verified locally, not yet on GitHub. Lint still reports `no-explicit-any` warnings.

## Build steps 1 to 5 (TRD 2.0)

- **Completed**: 2026-12-25 on branch `feat/stile-v2`
- Tasks 1.1 to 1.19: contracts, core, CLI, loaders, rules, reporters, preset, sample app and end-to-end tests
- Task 1.20: release packages build and install outside the repository (**not published**)
- Step 2: versioned report schema, validation and `Query`
- Step 3: local store and HTML report
- Step 4: MCP server
- Step 5: ingester, ClickHouse store and Grafana dashboards (checked against a stub at first; see R.2)

- **R.4** (2026-12-25): HTML report viewed in headless Chrome, light, dark and narrow
- Cross-project totals use the configured scoring in `stile report`

- **R.2** (2026-12-25): ingester, ClickHouse 26.12 and Grafana 13.4.1 verified with the compose file; Grafana now uses a read-only user

- **R.3** (2026-12-25): CI passes on GitHub for `main` at cedc341

- `stile server up|down|status|token` and `stile init --server`; guides in `docs/` (2026-12-25)
- R.1: published `@stile/cli` and `@stile/types` 0.1.0 to npm (2026-12-25)
- Upgraded fastify to 5, zod to 4 and glob to 15; the built CLI installs with no audit warnings (2026-12-25)
- Step 6: `init` creates `tokens.json` and suggests the design system; adoption per design system (2026-12-25)
- Step 8: `stile dashboard` with Shaper and MCP, without Docker (2026-12-25; not run on Linux)
- Step 7: `init` reads MUI, Ant Design and Chakra themes (2026-12-25; Ant Design and Chakra tested with unit tests only)

---

## Step 9: better dashboards (2026-12-25)

Design system shares in the MCP score tools and a Grafana panel; MCP and dashboard totals use the config's `scoring`; Grafana totals average the stored scores.

## Step 10: tracking across projects and versions (2026-12-25)

Design system package versions are tracked without listing them; versions are in every score point (MCP); Grafana has a version timeline, the local dashboard a projects-per-version chart.

## Task 20: two Grafana views (2026-12-28)

"Stile Design System" for all projects and "Stile App" for one, with a trend for all selected projects and scores per
folder. Tested with 50 projects; `stile server up` over an existing install was not tested.

## Task 13: copy detection test (2026-12-28)

Tried on open source React projects, checked by hand: too many false alarms for a rule. It led to the "built on the
design system" number instead.

## Task 14: changed files as JSON (2026-12-28)

`stile scan --changed --json` prints the findings and marks those on added lines, so tools can read a partial scan.

## Task 16: plain tags in the `pattern` rule (2026-12-28)

`element: "button"` flags a plain HTML tag a team has a component for. Off unless the team adds it; the design
system's own files are skipped.

## Task 21: deprecated components (2026-12-28)

`deprecated: { OldButton: "Use Button" }` reports each JSX use of a listed design system component, and both Grafana
views show what is still in use. The list comes from the config or a shared preset; `@deprecated` in the package's
types is not read.

## Task 22: icon-only controls without a name (2026-12-28)

`a11y: { iconOnly: { IconButton: {} } }` reports icon-only design system controls with no accessible name, and a custom
score with `checks: true` shows the share that have one. Built in, not a separate package, because it needs no ESLint;
wrapping jsx-a11y gave 3 real of 30 findings.

## Task 15: Claude live view (2026-12-28)

`plugins/stile-live`, a mod: one row above the prompt with the new values without a token in the UI files Claude
edited. It runs Stile only right after Claude's own `stile scan`. The "files read" ticks were dropped: an opened file
is not a followed rule. Tests are run by hand with `claude plugin test plugins/stile-live`; CI does not run them.

The first real session showed no row: Claude edited through `sed` and `python3`, not the edit tools. 0.2.0 asks git
what changed, keeps the row visible and adds buttons. Git part: `node --no-warnings plugins/stile-live/real-git.mjs`.
0.3.0 (2026-12-29) reworked the row and the pane and added a project scan that runs only on a press.

## Prop usage (2026-12-29)

`deprecated` also names a prop or a value (`"Button[variant=link]"`). Uses the code doesn't show are separate `info`
findings, so "0 left" is honest. No inventory of all props: the only published case of a team acting on one was a
cleanup of redundant values, and the data is large. No className score: most such classes in the trial only set a size.

## Notes
- Tasks moved here from `to-do.md` when completed
- Include completion date and any relevant notes

