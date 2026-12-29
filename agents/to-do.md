# Stile - Tasks To Do

## Current Tasks

| ID | Task | Why it is open | Status |
|---|---|---|---|
| 12 | Check the target user with design system owners, and show them the two Grafana views and "built on the design system" | `docs/positioning.md` states it, but it is an assumption | Not started |
| 17 | `/stile` side panel (in `plugins/stile-live`) | The full story of a task: scans, fixes, questions, what is open. The pane shows findings by file and a project scan; fixes, questions and history are not in it | Waits for devs to find the row (15) useful; not part of 0.4.0 |
| 18 | Notes under edits (in `plugins/stile-live`) | Shows a problem where it was made | Waits for demand |
| 19 | Motion tokens: durations and easing | The `tokens` rule doesn't check them; one person asked | Waits for demand |

Order: next is 12, showing the two dashboard views to design system owners. Before a release, run the mod's tests by hand: `claude plugin test plugins/stile-live`.

Not planned: improvised states, and long text or empty and error states, which need the rendered page.

## Decided

- **Copies (13, done 2026-12-28):** code alone can't show them reliably, so there is no possible-copy rule, no
  `stile review` and no file of approved exceptions. If teams ask to keep something, use a comment in the code; it
  must not change a score.
- **Wrappers:** a local component counts as built on the design system when at most 30% of its judged JSX is custom. It
  is a separate number and never part of adoption.
- **Prop usage:** `deprecated` retires props and values; no prop inventory. Revisit if a real team retires something
  with this within two releases.

- **Reports:** no SARIF or Markdown reporter (owner's decision, 2026-12-29).
- **File owners (`hook-owners`):** ask design system owners first whether results by folder are enough.

## What each feature must find out

- **17:** What devs still want to know after using the live row.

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

Small features need no separate research round.
