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
const SED = `sed -i '' 's/a/b/' src/A.tsx`

// Stands for the engine beneath the plugin. "tree" is the work tree: path to content, for what differs from HEAD
function world(on: any) {
  const world = {
    tree: {} as Record<string, string>,
    // What a tool call does to the tree
    does: null as null | (() => void),
    stdout: report([OLD, NEW, TOKEN]), stderr: '',
    hasConfig: true, hasGit: true, isShown: true, isDenied: false,
    // Held back until the clock moves, to overlap calls with a look
    gitDelay: 0,
    looks: 0, git: 0, runs: [] as string[][], opened: [] as string[],
    // Holds a scan back until the clock moves
    scanDelay: 0,
    clock: mock.clock(on),
  }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 's' }))
  on('session.surfaces', () => ({ value: world.isShown ? ['terminal'] : [] }))
  on('ui.open', (_: any, e: any) => {
    world.opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => ({ value: undefined }))
  on('turn.complete', () => ({ text: '' }))
  on('tool.check', () => (world.isDenied ? { decision: 'deny', reason: 'no' } : { decision: 'allow' }))
  // Every Bash call fails, as a scan with findings does (exit 1)
  on('tool.run', (_: any, e: any) => {
    world.does?.()
    world.does = null
    return e.tool === 'Bash' ? { result: {}, isError: true, text: 'exit 1' } : { result: {} }
  })
  on('fs.read', () => {
    if (!world.hasConfig) throw new Error('ENOENT')
    return { value: 'module.exports = {}' }
  })
  on('process.run', async (_: any, e: any) => {
    const done = (stdout: string, stderr = '', exitCode = 0) => ({ value: { exitCode, stdout, stderr } })
    if (e.argv[0] !== 'git') {
      world.runs.push([...e.argv])
      if (world.scanDelay) await world.clock.sleep(world.scanDelay)
      return done(world.stdout, world.stderr)
    }
    world.git++
    if (!world.hasGit) return done('', 'not a git repository', 128)
    const [command] = e.argv.slice(2)
    if (command === 'rev-parse') return done('abc\n')
    if (command === 'diff') {
      world.looks++
      const names = Object.keys(world.tree)
      if (world.gitDelay) await world.clock.sleep(world.gitDelay)
      return done(names.map(name => `${name}\0`).join(''))
    }
    if (command === 'ls-files') return done('')
    const paths = e.init.stdin.split('\n').filter(Boolean)
    return done(paths.map((path: string) => `${world.tree[path.slice('/p/'.length)]}\n`).join(''))
  })
  on('ui.render', ($: any, e: any) => {
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  return world
}

const start = ($: any) => $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true })

/** A Bash call that leaves "files" in the tree */
async function bash($: any, w: ReturnType<typeof world>, command: string, files?: Record<string, string>) {
  if (files) w.does = () => Object.assign(w.tree, files)
  await $.tool.call({ tool: 'Bash', command })
  await w.clock.settle()
}

async function row($: any) {
  const ui = await $.ui.mount(BAND)
  const text = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()
  return text
}

async function buttons($: any) {
  const ui = await $.ui.mount(BAND)
  const found = []
  for (const key of ['show', 'check']) if (await ui.find({ key })) found.push(key === 'show' ? 'Show' : (await ui.find({ key })).props.label)
  await ui.unmount()
  return found
}

async function press($: any, w: ReturnType<typeof world>, key = 'check') {
  const ui = await $.ui.mount(BAND)
  await ui.press({ key })
  await w.clock.settle()
  await ui.unmount()
}

test('sed and the scan in one command that exits 1', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(w.runs).toEqual([['npx', '--no-install', 'stile', 'scan', '--changed', 'abc', '--json']])
  expect(await row($)).toBe('Stile  1 new value without a token')
})

test('a heredoc, Edit and NotebookEdit all count; a later change is "edited since"', async ($, on) => {
  const w = world(on)
  await start($)
  expect(await row($)).toBe('Stile  no UI changes yet')
  await bash($, w, "python3 - <<'E'\nopen('src/A.tsx','w')\nE", { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  1 UI file changed, not checked yet')
  w.does = () => (w.tree['src/B.css'] = '1')
  await $.tool.call({ tool: 'Edit', file_path: '/p/src/B.css', old_string: 'a', new_string: 'b' })
  await w.clock.settle()
  expect(await row($)).toBe('Stile  2 UI files changed, not checked yet')
  w.does = () => (w.tree['src/n.jsx'] = '1')
  await $.tool.call({ tool: 'NotebookEdit', notebook_path: '/p/n.ipynb', new_source: '' })
  await w.clock.settle()
  expect(await row($)).toBe('Stile  3 UI files changed, not checked yet')
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  1 new value without a token')
  await bash($, w, 'npx prettier --write src', { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  1 new value without a token, edited since')
})

test('what already differed counts only once it changes; a revert drops out', async ($, on) => {
  const w = world(on)
  w.tree = { 'src/A.tsx': 'mine', 'src/notes.ts': '1' }
  await start($)
  await bash($, w, 'ls', { 'src/notes.ts': '2' })
  expect(await row($)).toBe('Stile  no UI changes yet')
  await bash($, w, SED, { 'src/A.tsx': 'theirs' })
  expect(await row($)).toBe('Stile  1 UI file changed, not checked yet')
  w.does = () => delete w.tree['src/A.tsx']
  await bash($, w, 'git checkout src/A.tsx')
  expect(await row($)).toBe('Stile  no UI changes yet')
})

test('a change made between calls is seen when the turn ends', async ($, on) => {
  const w = world(on)
  await start($)
  w.tree['src/A.tsx'] = '1'
  await $.turn.complete({ reason: 'answer', answer: '', turnId: 't', durationMs: 1 } as any)
  await w.clock.settle()
  expect(await row($)).toBe('Stile  1 UI file changed, not checked yet')
})

test('looks do not overlap: calls during one ask for a single look after it', async ($, on) => {
  const w = world(on)
  await start($)
  const before = w.looks
  w.gitDelay = 100
  await bash($, w, SED, { 'src/A.tsx': '1' })
  await bash($, w, SED, { 'src/B.tsx': '1' })
  await bash($, w, SED, { 'src/C.tsx': '1' })
  expect(w.looks - before).toBe(1)
  await w.clock.advance(100)
  await w.clock.advance(100)
  expect(w.looks - before).toBe(2)
  expect(await row($)).toBe('Stile  3 UI files changed, not checked yet')
})

test('the row and its buttons in each state; a press runs without Claude', async ($, on) => {
  const w = world(on)
  await start($)
  expect(await row($)).toBe('Stile  no UI changes yet')
  expect(await buttons($)).toEqual(['Check changes'])
  // Nothing changed this session: everything uncommitted
  await press($, w)
  expect(w.runs).toEqual([['npx', '--no-install', 'stile', 'scan', '--changed', 'HEAD', '--json']])
  expect(await row($)).toBe('Stile  1 new value without a token in uncommitted changes')
  expect(await buttons($)).toEqual(['Show', 'Check again'])
  await bash($, w, SED, { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  1 UI file changed, not checked yet')
  expect(await buttons($)).toEqual(['Check changes'])
  w.stdout = report([OLD, TOKEN])
  await press($, w)
  expect(w.runs[1]).toContain('abc')
  expect(await row($)).toBe('Stile  no new values without a token')
  expect(await buttons($)).toEqual(['Check again'])
  w.stdout = report([NEW, NEW])
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  2 new values without a token')
  await bash($, w, SED, { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  2 new values without a token, edited since')
  expect(await buttons($)).toEqual(['Show', 'Check again'])
})

test('one check at a time', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, SED, { 'src/A.tsx': '1' })
  w.scanDelay = 100
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'check' })
  await w.clock.settle()
  expect((await ui.find({ type: 'Text' }))?.text).toBe('Stile  checking...')
  expect(await ui.find({ key: 'check' })).toBeUndefined()
  await bash($, w, SCAN)
  await w.clock.advance(100)
  await w.clock.settle()
  expect(w.runs.length).toBe(1)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('Stile  1 new value without a token')
  await ui.unmount()
})

test('Show opens a pane with at most 50 findings, and Close', async ($, on) => {
  const w = world(on)
  w.stdout = report(Array.from({ length: 53 }, () => NEW))
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  await press($, w, 'show')
  expect(w.opened).toEqual(['stile-findings'])
  const pane = await $.ui.mount({
    plugin: 'stile-live', surface: 'terminal', component: 'Pane', requestId: 'stile-findings',
    props: { title: 'Stile', isFocused: true, bodyColumns: 80, placement: 'inline', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  } as const)
  const texts = (await pane.findAll({ type: 'Text' })).map((one: any) => one.text)
  expect(texts.length).toBe(51)
  expect(texts[0]).toBe('src/A.tsx:2  Hardcoded color "#f97316"; no token has this value')
  expect(texts[50]).toBe('and 3 more')
  await pane.press({ key: 'close' })
  await pane.unmount()
})

test('runs only after a stile scan that was allowed, once each', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, SCAN) // nothing changed yet
  await bash($, w, SED, { 'src/A.tsx': '1' })
  await bash($, w, 'grep -r "stile scan" .')
  await bash($, w, 'git commit -m "run stile scan"')
  w.isDenied = true
  await bash($, w, SCAN)
  expect(w.runs.length).toBe(0)
  w.isDenied = false
  await bash($, w, 'cd . && ./node_modules/.bin/stile scan')
  expect(w.runs.length).toBe(1)
})

test('no config: no git, no row, no run; a config added later starts from then', async ($, on) => {
  const w = world(on)
  w.hasConfig = false
  w.tree = { 'src/Before.tsx': '1' }
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(w.git).toBe(0)
  expect(await row($)).toBeUndefined()
  w.hasConfig = true
  await bash($, w, 'npx stile init')
  expect(await row($)).toBe('Stile  no UI changes yet')
  await bash($, w, SED, { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  1 UI file changed, not checked yet')
})

test('no git: the row says so, without a button', async ($, on) => {
  const w = world(on)
  w.hasGit = false
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  needs git to check changes')
  expect(await buttons($)).toEqual([])
  expect(w.runs.length).toBe(0)
})

test('nothing is scanned where nothing is drawn', async ($, on) => {
  const w = world(on)
  w.isShown = false
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(w.runs.length).toBe(0)
})

test('failed checks', async ($, on) => {
  const w = world(on)
  await start($)
  w.stdout = report([], [{ file: 'src/Broken.tsx', source: 'jsx', message: 'x' }])
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  no new values without a token')
  w.stdout = report([], [{ file: 'src/A.tsx', source: 'jsx', message: 'x' }])
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  check failed')
  w.stdout = ''
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  check failed')
  // What 0.3.1 answers
  w.stderr = "error: unknown option '--json'\n"
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  needs @stile/cli 0.4.0 or later')
})

test('/clear starts the count again, and a survey hides the row', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, SED, { 'src/A.tsx': '1' })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await ui.unmount()
  await $.session.end({ reason: 'clear' } as any)
  expect(await row($)).toBe('Stile  no UI changes yet')
  await bash($, w, 'ls')
  expect(await row($)).toBe('Stile  no UI changes yet')
  await bash($, w, SED, { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  1 UI file changed, not checked yet')
})
