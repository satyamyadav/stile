import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { StileLiveState } from '../types'

const EMPTY: StileLiveState = {
  cwd: '', base: '', hasConfig: false, edited: [], result: null, isStale: false, edits: 0, resets: 0,
}
const session = atom({ plugin: 'stile-live', key: 'session' } as const, EMPTY)
const UI_FILE = /\.(tsx|jsx|css|scss)$/
// Only where a command starts, so "grep 'stile scan'" or a commit message runs nothing
const STILE_SCAN = /(^|[;&|\n(])\s*(\w+=\S*\s+)*((npx|pnpm|yarn|bunx?)\s+(exec\s+)?(-\S+\s+)*)?(\S*node_modules\/\.bin\/)?stile\s+scan\b/

const patch = ($: EngineInterface, change: (state: StileLiveState) => Partial<StileLiveState>) =>
  update($, session, state => ({ ...state, ...change(state) }))

const forget = ($: EngineInterface) =>
  patch($, state => ({ edited: [], result: null, isStale: false, resets: state.resets + 1 }))

async function rememberEdit($: EngineInterface, path: string) {
  const { cwd } = await read($, session)
  if (!UI_FILE.test(path) || !path.startsWith(`${cwd}/`)) return
  const hasConfig = await $.fs.read(`${cwd}/stile.config.js`).then(() => true, () => false)
  await patch($, state => ({
    hasConfig,
    edited: [...new Set([...state.edited, path])],
    result: typeof state.result === 'number' ? state.result : null,
    isStale: true,
    edits: state.edits + 1,
  }))
}

// Runs the project's own Stile and config: call only after Claude's scan was allowed to run
async function check($: EngineInterface) {
  const before = await read($, session)
  if (!before.hasConfig || !before.edited.length) return
  // Nobody to show it to, as under claude -p
  if (!(await $.session.surfaces()).length) return

  let result: StileLiveState['result'] = 'failed'
  try {
    const ran = await $.process.run(
      ['npx', '--no-install', 'stile', 'scan', '--changed', ...(before.base ? [before.base] : []), '--json'],
      { cwd: before.cwd, timeoutMs: 30_000 },
    )
    if (ran.stderr.includes("unknown option '--json'")) result = 'old'
    else {
      const report = JSON.parse(ran.stdout)
      const isEdited = (file: string) => before.edited.some(path => path.endsWith(`/${file}`))
      if (!report.errors.some((error: { file: string }) => isEdited(error.file))) {
        result = report.findings.filter(
          (found: { rule: string; file: string; added: boolean; data?: { token?: string } }) =>
            found.rule === 'tokens' && found.added && !found.data?.token && isEdited(found.file),
        ).length
      }
    }
  } catch {
    // Not installed, timed out or not JSON: the row says the check failed
  }

  await update($, session, state =>
    state.resets === before.resets ? { ...state, result, isStale: state.edits !== before.edits } : state,
  )
}

function rowText({ edited, result, isStale }: StileLiveState) {
  if (result === null) return `${edited.length} UI file${edited.length === 1 ? '' : 's'} edited, not checked yet`
  if (result === 'failed') return 'check failed'
  if (result === 'old') return 'needs @stile/cli 0.4.0 or later'
  const values = result === 0 ? 'no new values' : `${result} new value${result === 1 ? '' : 's'}`
  return `${values} without a token${isStale ? ', edited since' : ''}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // Runs again on a reload, where the first answers must stand
    if (!(await read($, session)).cwd) {
      const head = await $.process.run(['git', 'rev-parse', 'HEAD'], { cwd: e.cwd }).catch(() => null)
      await patch($, () => ({ cwd: e.cwd, base: head?.exitCode === 0 ? head.stdout.trim() : '' }))
    }
    return next(e)
  })

  // tool.run comes only once a call is allowed: a denied edit or scan never gets here
  on('tool.run', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError) await rememberEdit($, String((e as { file_path?: string }).file_path))
    return ran
  })

  on('tool.run', { tool: 'Bash' }, async ($, e, next) => {
    // A scan that finds something exits 1, so its result does not matter
    try {
      return await next(e)
    } finally {
      // On a timer, so Claude gets the result without waiting for ours
      if (STILE_SCAN.test(e.command)) $.clock.after(0, () => check($))
    }
  })

  on('prompt.submit', async ($, e, next) => {
    const { result, isStale } = await read($, session)
    const isPerson = ['composer', 'bridge', 'sdk', 'unclassified'].includes(e.origin.kind) && !e.isMeta
    if (isPerson && result === 0 && !isStale) await forget($)
    return next(e)
  })

  // No session.start follows /clear or /resume
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') await forget($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const state = await read($, session)
    if (e.props.hasSurvey || !state.hasConfig || !state.edited.length) return next(e)
    const { Text } = $.ui.resolve(e)
    return <Text dimColor wrap="truncate-end">{`Stile  ${rowText(state)}`}</Text>
  })
}
