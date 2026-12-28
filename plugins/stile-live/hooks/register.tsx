import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { StileLiveState } from '../types'
import { differing, head, isSame, since } from './changed'
import type { Run } from './changed'
import { changesIn, projectIn } from './report'
import { pane, row } from './views'
import type { Actions } from './views'

const EMPTY: StileLiveState = {
  cwd: '', hasConfig: false, base: '', start: {}, changed: {}, checked: {}, result: null, found: [],
  files: 0, project: null, isScanning: false, tab: 'changes', isUncommitted: false, isChecking: false, resets: 0,
}
const PANE = 'stile-findings'
const changes = atom({ plugin: 'stile-live', key: 'changes' } as const, EMPTY)
// Only where a command starts, so "grep 'stile scan'" or a commit message runs nothing
const STILE_SCAN = /(^|[;&|\n(])\s*(\w+=\S*\s+)*((npx|pnpm|yarn|bunx?)\s+(exec\s+)?(-\S+\s+)*)?(\S*node_modules\/\.bin\/)?stile\s+scan\b/

// One refresh at a time; calls made while it runs ask for one more after it
let refreshing: Promise<void> | null = null
let isAsked = false
// One run of Stile at a time; a second press, or Claude's scan, joins the run of its kind
let queue: Promise<void> = Promise.resolve()
const pending: { changes?: Promise<void>; project?: Promise<void> } = {}

const patch = ($: EngineInterface, change: (state: StileLiveState) => Partial<StileLiveState>) =>
  update($, changes, state => ({ ...state, ...change(state) }))

const gitIn = ($: EngineInterface, cwd: string): Run => (argv, stdin) =>
  $.process.run(argv, { cwd, stdin, timeoutMs: 30_000 })

async function findConfig($: EngineInterface) {
  const { cwd, hasConfig } = await read($, changes)
  const found = await $.fs.read(`${cwd}/stile.config.js`).then(() => true, () => false)
  if (found !== hasConfig) await patch($, () => ({ hasConfig: found }))
  return found
}

// Remembers what differs already, which is not this session's work
async function baseline($: EngineInterface) {
  const { cwd, resets } = await read($, changes)
  if (!(await findConfig($))) return
  try {
    const run = gitIn($, cwd)
    const base = await head(run)
    const start = await differing(run, cwd, base)
    await patch($, state => (state.resets === resets ? { base, start } : {}))
  } catch {
    // No git, or no commit yet: the row says so
  }
}

async function look($: EngineInterface) {
  const { cwd, base, start, resets } = await read($, changes)
  // A config added during the session starts the count from then
  if (!base) return baseline($)
  if (!(await findConfig($))) return
  try {
    const changed = since(start, await differing(gitIn($, cwd), cwd, base))
    // An unchanged set is not written again, which would only redraw
    await update($, changes, state =>
      state.resets !== resets || isSame(state.changed, changed) ? state : { ...state, changed },
    )
  } catch {
    // A file that went away between two git calls: the next look finds it
  }
}

async function drain($: EngineInterface) {
  try {
    do {
      isAsked = false
      await look($)
    } while (isAsked)
  } finally {
    refreshing = null
  }
}

function refresh($: EngineInterface) {
  isAsked = true
  refreshing ??= drain($)
  return refreshing
}

// Runs the project's own Stile and config. Streamed, so a large result is not cut at run()'s 4 MiB
async function stile($: EngineInterface, cwd: string, args: string[], timeoutMs: number) {
  const child = $.process.spawn({ argv: ['npx', '--no-install', 'stile', 'scan', ...args], cwd })
  const out = { stdout: '', stderr: '' }
  let timer: { cancel: () => void } | undefined
  const late = new Promise<never>((_, reject) => {
    timer = $.clock.after(timeoutMs, () => reject(new Error('Too slow')))
  })
  const all = (async () => {
    for await (const { stream, text } of child) out[stream] += text
  })()
  try {
    await Promise.race([all, late])
    return out
  } finally {
    timer?.cancel()
    // Ends a child that is still running
    void child.return(undefined as never).catch(() => {})
  }
}

// The changes check: only for the person's press, or after Claude's scan was allowed
async function checkChanges($: EngineInterface, isPress: boolean) {
  await refresh($)
  const before = await read($, changes)
  const paths = Object.keys(before.changed)
  if (!before.hasConfig || !before.base) return
  // Claude's scan: nothing to report without a change, or anyone to report it to (claude -p)
  if (!isPress && (!paths.length || !(await $.session.surfaces()).length)) return
  await patch($, () => ({ isChecking: true }))

  // With nothing changed this session, a press checks all that is uncommitted
  const isUncommitted = !paths.length
  let outcome: Partial<StileLiveState> = { result: 'failed', found: [], files: 0 }
  try {
    const args = ['--changed', isUncommitted ? 'HEAD' : before.base, '--json']
    const { stdout, stderr } = await stile($, before.cwd, args, 30_000)
    if (stderr.includes("unknown option '--json'")) outcome = { ...outcome, result: 'old' }
    else outcome = changesIn(stdout, paths) ?? outcome
  } catch {
    // Not installed, timed out or not JSON: the row says the check failed
  }

  await update($, changes, state =>
    state.resets === before.resets
      ? { ...state, ...outcome, isChecking: false, isUncommitted, checked: before.changed }
      : { ...state, isChecking: false },
  )
}

// The whole project: only ever for the person's press
async function scanProject($: EngineInterface) {
  const before = await read($, changes)
  if (!(await findConfig($))) return
  await patch($, () => ({ isScanning: true }))
  let project: StileLiveState['project'] = 'failed'
  try {
    const { stdout, stderr } = await stile($, before.cwd, ['--json'], 120_000)
    // 0.4.0 has --json for changed files only, older ones not at all
    if (stderr.includes('--json needs --changed') || stderr.includes("unknown option '--json'")) project = 'old'
    else project = projectIn(stdout, await $.clock.now())
  } catch {
    // Not installed, timed out or not JSON: the pane says the scan failed
  }
  await update($, changes, state =>
    state.resets === before.resets ? { ...state, project, isScanning: false } : { ...state, isScanning: false },
  )
}

function inTurn(kind: keyof typeof pending, job: () => Promise<void>) {
  return (pending[kind] ??= queue = queue
    .then(job)
    .catch(() => {})
    .then(() => {
      delete pending[kind]
    }))
}

const check = ($: EngineInterface, isPress: boolean) => inTurn('changes', () => checkChanges($, isPress))

async function openPane($: EngineInterface, tab: StileLiveState['tab']) {
  await patch($, () => ({ tab }))
  await $.ui.open({ id: PANE, title: 'Stile', focus: true, closeOnEscape: true })
}

// A press returns at once; Stile runs on a timer
const actions = ($: EngineInterface): Actions => ({
  check: () => {
    $.clock.after(0, () => check($, true))
  },
  scan: async () => {
    await openPane($, 'project')
    $.clock.after(0, () => inTurn('project', () => scanProject($)))
  },
  open: tab => openPane($, tab),
  close: () => $.ui.close({ id: PANE }),
})

export const register: Register = on => {
  // Awaited, so the start is remembered before Claude changes anything
  on('session.start', async ($, e, next) => {
    // A reload ends a run that was under way
    await patch($, () => ({ isChecking: false, isScanning: false }))
    // Runs again on a reload, where the first answers must stand
    if (!(await read($, changes)).cwd) {
      await patch($, () => ({ cwd: e.cwd }))
      await baseline($)
    }
    return next(e)
  })

  // tool.run comes only once a call is allowed: a denied command never gets here
  on('tool.run', { tool: ['Edit', 'Write', 'NotebookEdit', 'Bash'] }, async ($, e, next) => {
    // A command that fails, as a scan with findings does, may still have changed files
    try {
      return await next(e)
    } finally {
      const isScan = e.tool === 'Bash' && STILE_SCAN.test(e.command)
      // On a timer, so Claude gets the result without waiting for ours
      $.clock.after(0, () => (isScan ? check($, false) : refresh($)))
    }
  })

  // Catches what changed after the last call: a Stop hook's formatter, a background command
  on('turn.complete', ($, e, next) => {
    $.clock.after(0, () => refresh($))
    return next(e)
  })

  // No session.start follows /clear or /resume
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') {
      await patch($, ({ cwd, isChecking, isScanning, resets }) => ({ ...EMPTY, cwd, isChecking, isScanning, resets: resets + 1 }))
      await baseline($)
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const state = await read($, changes)
    if (e.props.hasSurvey || !state.hasConfig) return next(e)
    return row($.ui.resolve(e), state, e.props.bodyColumns, actions($))
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    pane($.ui.resolve(e), await read($, changes), actions($)),
  )
}
