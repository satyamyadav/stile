# Stile - Tasks To Do

## Current Tasks

| ID | Task | Why it is open | Status |
|---|---|---|---|
| 12 | Check the target user with design system owners | `docs/positioning.md` states it, but it is an assumption | Not started |
| 13 | Copy detection test (throwaway script, outside the repository) | Agents rebuild components that look right but aren't connected to the design system. Can code alone show it? | Not started |
| 14 | JSON output for `stile scan --changed` | It keeps only the `terminal` reporter, so tools can't read the result | Not started |
| 15 | Claude live view: a strip with the skill's steps and new decisions (own project) | Nobody can see whether the skill was followed | Waits for 14 |
| 16 | Possible-copy rule, with approved exceptions | Copies pass review and miss the next design change | Waits for 13 to find real copies with few false alarms |
| 17 | `/stile` side panel (same project as 15) | The full story of a task: scans, fixes, questions, what is open | Waits for devs to find 15 useful |
| 18 | Notes under edits (same project as 15) | Shows a problem where it was made | Waits for demand |
| 19 | Motion tokens: durations and easing | The `tokens` rule doesn't check them; one person asked | Waits for demand |

Order: 13 and 14 now (independent of each other), then 15, then 16 and 17, then 18 and 19.

Not planned: improvised states, and long text or empty and error states, which need the rendered page.
Deprecations and prop usage are on the public roadmap; look at deprecations together with 16.

## What each feature must find out

- **13:** Try similar names, wrapping a plain HTML element the design system covers, and similar props. Count real
  copies against false alarms on a few open source React projects, checked by hand. Set the pass mark before running.
- **14:** What a tool needs from the result, while a partial scan still saves and sends nothing. Start at `runScan` in
  `packages/cli/src/commands.ts`, `Report` in `packages/types` and `packages/reporters/src/json.ts`.
- **15:** Which steps can be seen reliably (config and tokens read, components looked up, UI edited, scan run), and
  whether seeing them helps. It only watches: no blocking, no automatic fixes, nothing sent. Cover no Stile, no git, a
  failed scan and a skipped step. Decide its name, repository, install, and how it fits with `skills/stile/SKILL.md`.
- **16:** How copies are reported, approved and counted over time. Reuse the origin lookup in
  `packages/rules/src/categorize.ts`. Compare with Buoy and Subpixel. Starting position: it changes no score.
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

13 is an experiment and stops after step 3 with its numbers. 14 is small: one research agent, then the spec.
