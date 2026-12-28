# Stile - Tasks To Do

## Current Tasks

| ID | Task | Why it is open | Status |
|---|---|---|---|
| 12 | Check the target user with design system owners | `docs/positioning.md` states it, but it is an assumption | Not started |
| 20 | Two Grafana views: "Stile Design System" (all projects) and "Stile App" (one project) | The dashboards are split into summary and tables, but a design system owner and an app team ask different questions | In Progress |
| 14 | JSON output for `stile scan --changed` | It keeps only the `terminal` reporter, so tools can't read the result | Next |
| 16 | Flag plain tags a team chooses, such as `<button>`, in the `pattern` rule | Copies can't be detected reliably (13), but a team can name the tags it has a component for | Next, with 14 |
| 21 | Deprecated components: which are still used, where and in which projects | Owners can't remove a component without knowing | Not started |
| 22 | Accessibility add-on, `@stile/rule-a11y` | Each team copies the example in `docs/accessibility.md` | Not started |
| 15 | Claude live view: a strip with the skill's steps and new decisions (own project) | Nobody can see whether the skill was followed | Waits for 14 |
| 17 | `/stile` side panel (same project as 15) | The full story of a task: scans, fixes, questions, what is open | Waits for devs to find 15 useful |
| 18 | Notes under edits (same project as 15) | Shows a problem where it was made | Waits for demand |
| 19 | Motion tokens: durations and easing | The `tokens` rule doesn't check them; one person asked | Waits for demand |

Order: 20, then 14 with 16, then 21, 22, 15 and 17. Release after 14 and 16; it also carries "built on the design system".

Not planned: improvised states, and long text or empty and error states, which need the rendered page.
Prop usage is on the public roadmap, without a date.

## Decided

- **Copies (13, done 2026-12-28):** code alone can't show them reliably, so there is no possible-copy rule, no
  `stile review` and no file of approved exceptions. If teams ask to keep something, use a comment in the code; it
  must not change a score.
- **Wrappers:** a local component counts as built on the design system when at most 30% of its judged JSX is custom. It
  is a separate number and never part of adoption.

## What each feature must find out

- **20:** Whether each view answers its reader's questions with the data already stored. Show it, and the "built on the
  design system" number, to one or two design system owners.
- **14:** `stile scan --changed --json` prints `{schemaVersion, partial: true, base, scanned, findings, errors}` and no
  scores, and marks findings on added lines. Status lines go to stderr. A bad ref or config prints nothing to stdout
  and exits 1. A partial scan still saves and sends nothing. Start at `runScan` in `packages/cli/src/commands.ts`.
- **16:** Off by default, with the team's own message; skips the design system's own files.
- **21:** Where the list comes from (config, or `@deprecated` in the package's types), and what to use instead.
  Add its panels to both views.
- **22:** Use `eslint-plugin-jsx-a11y` with a maintained ESLint. Map design system components to the elements they
  render. Own score, outside the overall one; it means problems found in code, not that an app is accessible. Show
  panels only for projects that use it.
- **15:** Which steps can be seen reliably (config and tokens read, components looked up, UI edited, scan run), and
  whether seeing them helps. It only watches: no blocking, no automatic fixes, nothing sent. Cover no Stile, no git, a
  failed scan and a skipped step. Decide its name, repository, install, and how it fits with `skills/stile/SKILL.md`.
- **17:** What devs still want to know after using 15.

---

## Instructions
- When a task is completed, move it to `done.md`
- Update the status to "In Progress" when working on a task
- Add notes or blockers as needed

### When a feature is picked

It starts with research and a spec, not code. At most 6 agents per feature, fewer for small ones.

| Step | Who | Output |
|---|---|---|
| 1. Frame | Lead (main session) | The question, limits and what counts as success |
| 2. Research, in parallel | Light agents (Haiku) for lookups; mid-level agents (Sonnet) for code tracing, other tools and trials | Short findings with sources |
| 3. Challenge | One strong agent (Opus) that sees the findings, not the lead's opinion | Gaps, risks, reasons not to build |
| 4. Spec | Lead | One page: behaviour, limits, tests, what is left out |
| **Stop** | Owner | Build, change or drop |
| 5. Build | Lead, or mid-level agents for separate parts | New branch, with tests |
| 6. Review | One strong agent that didn't build it | Findings fixed or explained |
| **Stop** | Owner | Merge, push or publish, each only when asked |

Small features (14, 16, 20) need no separate research round.
