import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { StileLiveState } from '../types'
import { differing, head, isSame, since } from './changed'
import type { Run } from './changed'

const EMPTY: StileLiveState = {
  cwd: '', hasConfig: false, base: '', start: {}, changed: {}, checked: {}, result: null, found: [],
  isUncommitted: false, isChecking: false, resets: 0,
}
const PANE = 'stile-findings'
const SHOWN = 50
const changes = atom({ plugin: 'stile-live', key: 'changes' } as const, EMPTY)
// Only where a command starts, so "grep 'stile scan'" or a commit message runs nothing
const STILE_SCAN = /(^|[;&|\n(])\s*(\w+=\S*\s+)*((npx|pnpm|yarn|bunx?)\s+(exec\s+)?(-\S+\s+)*)?(\S*node_modules\/\.bin\/)?stile\s+scan\b/

// One refresh at a time; calls made while it runs ask for one more after it
let refreshing: Promise<void> | null = null
let isAsked = false
// One check at a time: a second press, or Claude's scan, joins the one that runs
let checking: Promise<void> | null = null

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

// Runs the project's own Stile and config: only for the person's press, or after Claude's scan was allowed
async function scan($: EngineInterface, isPress: boolean) {
  await refresh($)
  const before = await read($, changes)
  const paths = Object.keys(before.changed)
  if (!before.hasConfig || !before.base) return
  // Claude's scan: nothing to report without a change, or anyone to report it to (claude -p)
  if (!isPress && (!paths.length || !(await $.session.surfaces()).length)) return
  await patch($, () => ({ isChecking: true }))

  // With nothing changed this session, a press checks all that is uncommitted
  const isUncommitted = !paths.length
  const isChanged = (file: string) => isUncommitted || paths.some(path => path === file || path.endsWith(`/${file}`))
  let result: StileLiveState['result'] = 'failed'
  let found: StileLiveState['found'] = []
  try {
    const ran = await $.process.run(
      ['npx', '--no-install', 'stile', 'scan', '--changed', isUncommitted ? 'HEAD' : before.base, '--json'],
      { cwd: before.cwd, timeoutMs: 30_000 },
    )
    if (ran.stderr.includes("unknown option '--json'")) result = 'old'
    else {
      const report = JSON.parse(ran.stdout)
      if (!report.errors.some((error: { file: string }) => isChanged(error.file))) {
        const values = report.findings.filter(
          (one: { rule: string; file: string; added: boolean; data?: { token?: string } }) =>
            one.rule === 'tokens' && one.added && !one.data?.token && isChanged(one.file),
        )
        result = values.length as number
        found = values.slice(0, SHOWN).map(({ file, line, message }: StileLiveState['found'][number]) => ({ file, line, message }))
      }
    }
  } catch {
    // Not installed, timed out or not JSON: the row says the check failed
  }

  await update($, changes, state =>
    state.resets === before.resets
      ? { ...state, isChecking: false, result, found, isUncommitted, checked: before.changed }
      : { ...state, isChecking: false },
  )
}

function check($: EngineInterface, isPress: boolean) {
  checking ??= scan($, isPress).finally(() => {
    checking = null
  })
  return checking
}

/** The row's words, and the label of its button, if it has one */
function row({ base, changed, checked, result, isUncommitted, isChecking }: StileLiveState) {
  if (isChecking) return { text: 'checking...' }
  if (!base) return { text: 'needs git to check changes' }
  const count = Object.keys(changed).length
  const isStale = !isSame(changed, checked)
  // Only a count of this session's files still says something once they have moved on
  const isOutdated = isStale ? isUncommitted || typeof result !== 'number' : !count && !isUncommitted
  if (result === null || isOutdated) {
    const text = count ? `${count} UI file${count === 1 ? '' : 's'} changed, not checked yet` : 'no UI changes yet'
    return { text, button: 'Check changes' }
  }
  const button = 'Check again'
  if (result === 'failed') return { text: 'check failed', button }
  if (result === 'old') return { text: 'needs @stile/cli 0.4.0 or later', button }
  const values = result === 0 ? 'no new values' : `${result} new value${result === 1 ? '' : 's'}`
  const where = isUncommitted ? ' in uncommitted changes' : ''
  return { text: `${values} without a token${where}${isStale ? ', edited since' : ''}`, button, canShow: result > 0 }
}

export const register: Register = on => {
  // Awaited, so the start is remembered before Claude changes anything
  on('session.start', async ($, e, next) => {
    // A reload ends a check that was running
    await patch($, () => ({ isChecking: false }))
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
      await patch($, ({ cwd, isChecking, resets }) => ({ ...EMPTY, cwd, isChecking, resets: resets + 1 }))
      await baseline($)
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const state = await read($, changes)
    if (e.props.hasSurvey || !state.hasConfig) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const { text, button, canShow } = row(state)
    return (
      <Box gap={2}>
        <Text dimColor wrap="truncate-end">{`Stile  ${text}`}</Text>
        {button && (
          <Box flexShrink={0} gap={1}>
            {canShow && (
              <Button
                key="show"
                label="Show"
                onPress={() => $.ui.open({ id: PANE, title: 'Stile', focus: true, closeOnEscape: true })}
              />
            )}
            <Button key="check" label={button} onPress={() => { $.clock.after(0, () => check($, true)) }} />
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { found, result } = await read($, changes)
    const { Box, Button, Text } = $.ui.resolve(e)
    const more = typeof result === 'number' ? result - found.length : 0
    return (
      <Box flexDirection="column">
        {found.map(one => (
          <Text>{`${one.file}:${one.line}  ${one.message}`}</Text>
        ))}
        {more > 0 && <Text dimColor>{`and ${more} more`}</Text>}
        {!found.length && <Text dimColor>No new values without a token.</Text>}
        <Button key="close" label="Close" role="dismiss" autoFocus onPress={() => $.ui.close({ id: PANE })} />
      </Box>
    )
  })
}
