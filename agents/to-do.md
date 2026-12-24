# Stile - Tasks To Do

Tasks for build step 1 in [`TRD.md`](TRD.md) (section 12). Defect details are in [`GAPS.md`](../GAPS.md).

## Step 0: Fix defects that carry forward

Complete. See [`done.md`](done.md).

## Step 1: Scanner

**Done when:** scores match hand-counted values on a sample app, and the published package runs in an outside repository.

### Foundations

| ID | Task | Acceptance | Needs | Status |
|---|---|---|---|---|
| 1.1 | Define contracts in `types` (TRD 4), including `Finding`, `Fact`, `Counts` and a draft `Report` | All contracts compile; `types` depends on nothing | 0.4 | Pending |
| 1.2 | Define the token file format and add it to the TRD | Format and one example are documented | — | Pending |
| 1.3 | Build a sample app with hand-counted results | Expected findings, facts, counts and scores are written down before the rules exist | 1.2 | Pending |

### Core and config

| ID | Task | Acceptance | Needs | Status |
|---|---|---|---|---|
| 1.4 | Config loading and validation (TRD 5) | Paths resolve against the config; default excludes apply; `validate` and `scan` run the same checks | 1.1 | Pending |
| 1.5 | Pipeline: loaders, rules, plugins | `share`, `use` and `after` work; `apiVersion` is checked; core depends only on `types` | 1.1, 1.4 | Pending |
| 1.6 | Failure behaviour (TRD 9) | Each row of the failure table has a test | 1.5 | Pending |

### Loaders and rules

Every rule needs inputs that must be flagged and inputs that must not.

| ID | Task | Acceptance | Needs | Status |
|---|---|---|---|---|
| 1.7 | `ts` loader (JS, TS, JSX, TSX) | Positions match the source file | 1.5 | Pending |
| 1.8 | Manifest loader | Reads package manifests and reports installed versions | 1.5 | Pending |
| 1.9 | `component-usage` rule | Aliases, namespace members and multi-line imports are classed correctly | 1.7 | Pending |
| 1.10 | `tokens` rule | Color, spacing, font size and radius; comments and URLs are not flagged | 1.2, 1.7 | Pending |
| 1.11 | `pattern` rule | Bans imports, props and text | 1.7 | Pending |
| 1.12 | `dependency` rule | Tracked packages are emitted as facts | 1.8 | Pending |
| 1.13 | `structure` rule | Flags wrong locations and names; its options are documented in the TRD | 1.5 | Pending |

### Output and release

| ID | Task | Acceptance | Needs | Status |
|---|---|---|---|---|
| 1.14 | Scoring plugin (TRD 7) | Weights, penalties and formulas can be changed; no data gives `n/a`; `scoringVersion` is recorded | 1.5 | Pending |
| 1.15 | Terminal reporter | Results by file and rule, then a score summary | 1.14 | Pending |
| 1.16 | JSON reporter | Output matches the draft `Report` | 1.14 | Pending |
| 1.17 | `preset-react` and `stile init` | A new project scans after naming only its design system | 1.9, 1.10, 1.12 | Pending |
| 1.18 | End-to-end tests | Run the built CLI from outside the sample app; scores match 1.3; no skips on environment errors | 1.3, 1.9–1.17 | Pending |
| 1.19 | Remove the old plugins and config format | No regex rules or v1.2 config paths remain | 1.18 | Pending |
| 1.20 | Build to JavaScript and publish to npm | The package installs and runs in an outside repository | 1.19 | Pending |

## Blockers and notes

- 1.20 needs an npm account and confirmation that the `@stile` scope is available. Publishing is done by, or approved by, the maintainer.
- Open questions 1–3 in the TRD do not block these steps. Question 4 (default preset) affects 1.17.

---

## Instructions
- When a task is completed, move it to `done.md`
- Update the status to "In Progress" when working on a task
- Add notes or blockers as needed
