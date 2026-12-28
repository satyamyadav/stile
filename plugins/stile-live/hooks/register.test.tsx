import { expect, mock, test } from 'claude-code/testing'

// Real `stile scan --changed <sha> --json` output: one old value, one new, one that has a token
const value = (line: number, value: string, added: boolean, token?: string) => ({
  message: `Hardcoded color "${value}"; ${token ? `use token ${token}` : 'no token has this value'}`,
  line, column: 46, data: { category: 'color', value, ...(token ? { token } : {}) },
  severity: 'warn', rule: 'tokens', file: 'src/A.tsx', added,
})
const OLD = value(1, '#111111', false)
const NEW = value(2, '#f97316', true)
const TOKEN = value(3, '#0055ff', true, 'color.brand')
const report = (findings: unknown[] = [], errors: unknown[] = []) =>
  JSON.stringify({ schemaVersion: 1, partial: true, base: 'abc', scanned: 1, findings, errors })

const BAND = {
  plugin: 'stile-live',
  surface: 'terminal',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const SCAN = 'npx --no-install stile scan --changed --fail-on warn'

// Stands for the engine beneath the plugin
function world(on: any) {
  const world = {
    stdout: report([OLD, NEW, TOKEN]), stderr: '', exitCode: 0,
    hasConfig: true, isShown: true, isDenied: false, runs: [] as string[][],
    clock: mock.clock(on),
  }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: 's' }))
  on('session.surfaces', () => ({ value: world.isShown ? ['terminal'] : [] }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('tool.check', () => (world.isDenied ? { decision: 'deny', reason: 'no' } : { decision: 'allow' }))
  // Claude's own scan finds something: exit 1
  on('tool.run', (_: any, e: any) => (e.tool === 'Bash' ? { result: {}, isError: true, text: 'exit 1' } : { result: {} }))
  on('fs.read', () => {
    if (!world.hasConfig) throw new Error('ENOENT')
    return { value: 'module.exports = {}' }
  })
  on('process.run', (_: any, e: any) => {
    if (e.argv[0] === 'git') return { value: { exitCode: 0, stdout: 'abc\n', stderr: '' } }
    world.runs.push([...e.argv])
    return { value: { exitCode: world.exitCode, stdout: world.stdout, stderr: world.stderr } }
  })
  on('ui.render', ($: any, e: any) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  return world
}

const start = ($: any) => $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })
const edit = ($: any, path = '/p/src/A.tsx') =>
  $.tool.call({ tool: 'Edit', file_path: path, old_string: 'a', new_string: 'b' })
const prompt = ($: any) => $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } })

async function bash($: any, clock: any, command = SCAN) {
  await $.tool.call({ tool: 'Bash', command })
  await clock.settle()
}

async function row($: any) {
  const ui = await $.ui.mount(BAND)
  const text = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()
  return text
}

test('edit, check, edit again', async ($, on) => {
  const w = world(on)
  await start($)
  expect(await row($)).toBeUndefined()
  await edit($)
  expect(await row($)).toBe('Stile  1 UI file edited, not checked yet')
  await edit($, '/p/src/B.css')
  expect(await row($)).toBe('Stile  2 UI files edited, not checked yet')
  await bash($, w.clock)
  expect(w.runs).toEqual([['npx', '--no-install', 'stile', 'scan', '--changed', 'abc', '--json']])
  expect(await row($)).toBe('Stile  1 new value without a token')
  await edit($)
  expect(await row($)).toBe('Stile  1 new value without a token, edited since')
  await prompt($)
  expect(await row($)).toBe('Stile  1 new value without a token, edited since')
  w.stdout = report([NEW, NEW])
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  2 new values without a token')
})

test('clean stays until edited or the next prompt', async ($, on) => {
  const w = world(on)
  w.stdout = report([OLD, TOKEN])
  await start($)
  await edit($)
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  no new values without a token')
  await edit($)
  expect(await row($)).toBe('Stile  no new values without a token, edited since')
  await bash($, w.clock)
  await prompt($)
  expect(await row($)).toBeUndefined()
  await edit($)
  expect(await row($)).toBe('Stile  1 UI file edited, not checked yet')
})

test('runs only after a stile scan that was allowed, once each', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w.clock) // before any edit
  await edit($)
  await bash($, w.clock, 'grep -r "stile scan" .')
  await bash($, w.clock, 'git commit -m "run stile scan"')
  w.isDenied = true
  await bash($, w.clock)
  expect(w.runs.length).toBe(0)
  w.isDenied = false
  await bash($, w.clock, 'cd . && ./node_modules/.bin/stile scan')
  expect(w.runs.length).toBe(1)
})

test('only UI files Claude edited in this project count', async ($, on) => {
  const w = world(on)
  await start($)
  await edit($, '/p/src/A.ts')
  await edit($, '/elsewhere/src/A.tsx')
  expect(await row($)).toBeUndefined()
  await edit($, '/p/src/Other.tsx')
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  no new values without a token')
})

test('no config, no row and no run', async ($, on) => {
  const w = world(on)
  w.hasConfig = false
  await start($)
  await edit($)
  await bash($, w.clock)
  expect(await row($)).toBeUndefined()
  expect(w.runs.length).toBe(0)
})

test('nothing runs where nothing is drawn', async ($, on) => {
  const w = world(on)
  w.isShown = false
  await start($)
  await edit($)
  await bash($, w.clock)
  expect(w.runs.length).toBe(0)
})

test('failed checks', async ($, on) => {
  const w = world(on)
  await start($)
  await edit($)
  w.stdout = report([], [{ file: 'src/Broken.tsx', source: 'jsx', message: 'x' }])
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  no new values without a token')
  w.stdout = report([], [{ file: 'src/A.tsx', source: 'jsx', message: 'x' }])
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  check failed')
  w.stdout = ''
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  check failed')
  // What 0.3.1 answers
  w.stderr = "error: unknown option '--json'\n"
  w.exitCode = 1
  await bash($, w.clock)
  expect(await row($)).toBe('Stile  needs @stile/cli 0.4.0 or later')
})

test('/clear forgets, and a survey hides the row', async ($, on) => {
  world(on)
  await start($)
  await edit($)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await ui.unmount()
  await $.session.end({ reason: 'clear' } as any)
  expect(await row($)).toBeUndefined()
})
