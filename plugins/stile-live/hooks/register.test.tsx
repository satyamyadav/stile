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

const finding = (severity: string, file: string, line: number) =>
  ({ rule: 'tokens', severity, file, line, message: `${severity} in ${file}`, data: {} })
// The shape `stile scan --json` prints for a whole project
const PROJECT = JSON.stringify({
  schemaVersion: 1, partial: false, scanned: 90,
  scores: { adoption: 0.604, tokens: null, compliance: 0.5, overall: 0.58, custom: { a11y: 1 } },
  counts: { files: 90, checkedFiles: 88, errors: 1, warnings: 60, infos: 1 },
  findings: [
    ...Array.from({ length: 60 }, (_, i) => finding('warn', `src/${i % 7}.tsx`, i + 1)),
    finding('info', 'src/info.tsx', 1),
    finding('error', 'src/broken.tsx', 2),
  ],
  errors: [{ file: 'src/x.tsx', source: 'jsx', message: 'x' }],
})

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
    stdout: report([OLD, NEW, TOKEN]), stderr: '', project: PROJECT,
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
  on('process.spawn', async function* (_: any, e: any) {
    world.runs.push([...e.argv])
    if (world.scanDelay) await world.clock.sleep(world.scanDelay)
    if (world.stderr) yield { stream: 'stderr', text: world.stderr }
    const all = e.argv.includes('--changed') ? world.stdout : world.project
    // In two pieces, as a child writes
    if (all) yield { stream: 'stdout', text: all.slice(0, 10) }
    if (all.length > 10) yield { stream: 'stdout', text: all.slice(10) }
    return { value: { code: 0, signal: null } }
  })
  on('process.run', async (_: any, e: any) => {
    const done = (stdout: string, stderr = '', exitCode = 0) => ({ value: { exitCode, stdout, stderr } })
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

/** The row's words, without the mark */
async function row($: any, columns = 120) {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: columns } })
  const texts: string[] = (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  await ui.unmount()
  return texts.length ? `${texts[1]}  ${texts[2]}` : undefined
}

async function buttons($: any, columns = 120) {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: columns } })
  const found = (await ui.findAll({ type: 'Button' })).map((one: any) => one.props.label)
  await ui.unmount()
  return found
}

const PANE = {
  plugin: 'stile-live', component: 'Pane', requestId: 'stile-findings',
  props: { title: 'Stile', isFocused: true, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 90 }, view: {} },
} as const

async function paneText($: any, surface = 'terminal') {
  const ui = await $.ui.mount({ ...PANE, surface })
  const texts: string[] = (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  await ui.unmount()
  return texts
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
  expect(await row($)).toBe('Stile  1 new value without a token in 1 file')
})

test('a heredoc, Edit and NotebookEdit all count; a later change is "edited since"', async ($, on) => {
  const w = world(on)
  await start($)
  expect(await row($)).toBe('Stile  No UI changes yet')
  await bash($, w, "python3 - <<'E'\nopen('src/A.tsx','w')\nE", { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  1 file changed, not checked')
  w.does = () => (w.tree['src/B.css'] = '1')
  await $.tool.call({ tool: 'Edit', file_path: '/p/src/B.css', old_string: 'a', new_string: 'b' })
  await w.clock.settle()
  expect(await row($)).toBe('Stile  2 files changed, not checked')
  w.does = () => (w.tree['src/n.jsx'] = '1')
  await $.tool.call({ tool: 'NotebookEdit', notebook_path: '/p/n.ipynb', new_source: '' })
  await w.clock.settle()
  expect(await row($)).toBe('Stile  3 files changed, not checked')
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  1 new value without a token in 1 file')
  await bash($, w, 'npx prettier --write src', { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  1 value without a token, edited since')
})

test('what already differed counts only once it changes; a revert drops out', async ($, on) => {
  const w = world(on)
  w.tree = { 'src/A.tsx': 'mine', 'src/notes.ts': '1' }
  await start($)
  await bash($, w, 'ls', { 'src/notes.ts': '2' })
  expect(await row($)).toBe('Stile  No UI changes yet')
  await bash($, w, SED, { 'src/A.tsx': 'theirs' })
  expect(await row($)).toBe('Stile  1 file changed, not checked')
  w.does = () => delete w.tree['src/A.tsx']
  await bash($, w, 'git checkout src/A.tsx')
  expect(await row($)).toBe('Stile  No UI changes yet')
})

test('a change made between calls is seen when the turn ends', async ($, on) => {
  const w = world(on)
  await start($)
  w.tree['src/A.tsx'] = '1'
  await $.turn.complete({ reason: 'answer', answer: '', turnId: 't', durationMs: 1 } as any)
  await w.clock.settle()
  expect(await row($)).toBe('Stile  1 file changed, not checked')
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
  expect(await row($)).toBe('Stile  3 files changed, not checked')
})

test('the row and its buttons in each state; a press runs without Claude', async ($, on) => {
  const w = world(on)
  await start($)
  expect(await row($)).toBe('Stile  No UI changes yet')
  expect(await buttons($)).toEqual(['Check', 'Scan project'])
  // Nothing changed this session: everything uncommitted
  await press($, w)
  expect(w.runs).toEqual([['npx', '--no-install', 'stile', 'scan', '--changed', 'HEAD', '--json']])
  expect(await row($)).toBe('Stile  1 uncommitted value without a token')
  expect(await buttons($)).toEqual(['Review', 'Check again', 'Scan project'])
  await bash($, w, SED, { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  1 file changed, not checked')
  expect(await buttons($)).toEqual(['Check', 'Scan project'])
  w.stdout = report([OLD, TOKEN])
  await press($, w)
  expect(w.runs[1]).toContain('abc')
  expect(await row($)).toBe('Stile  Clean: no new values without a token')
  expect(await buttons($)).toEqual(['Check again', 'Scan project'])
  w.stdout = report([NEW, NEW])
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  2 new values without a token in 1 file')
  await bash($, w, SED, { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  2 values without a token, edited since')
  expect(await buttons($)).toEqual(['Review', 'Check again', 'Scan project'])
})

test('one run at a time', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, SED, { 'src/A.tsx': '1' })
  w.scanDelay = 100
  await press($, w)
  expect(await buttons($)).toEqual([])
  expect(await row($)).toBe('Stile  Checking...')
  await bash($, w, SCAN)
  await w.clock.advance(100)
  await w.clock.settle()
  expect(w.runs.length).toBe(1)
  expect(await row($)).toBe('Stile  1 new value without a token in 1 file')
})

test('Claude\'s scan during a project scan is checked after it', async ($, on) => {
  const w = world(on)
  await start($)
  w.scanDelay = 100
  await press($, w, 'project')
  expect(await row($)).toBe('Stile  Scanning the project...')
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(w.runs.length).toBe(1)
  await w.clock.advance(100)
  await w.clock.advance(100)
  expect(w.runs.map(argv => argv.includes('--changed'))).toEqual([false, true])
  expect(await row($)).toBe('Stile  1 new value without a token in 1 file')
})

test('Review opens the pane: values by file, at most 50', async ($, on) => {
  const w = world(on)
  w.stdout = report(Array.from({ length: 53 }, () => NEW))
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  await press($, w, 'review')
  expect(w.opened).toEqual(['stile-findings'])
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const texts = await paneText($, surface)
    expect(texts.filter(text => text === 'src/A.tsx').length).toBe(1)
    expect(texts.filter(text => text === '#f97316').length).toBe(50)
    expect(texts).toContain('and 3 more')
  }
})

test('Scan project runs on the press and shows scores, never by itself', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(w.runs.every(argv => argv.includes('--changed'))).toBe(true)
  await press($, w, 'project')
  expect(w.runs.at(-1)).toEqual(['npx', '--no-install', 'stile', 'scan', '--json'])
  expect(w.opened).toEqual(['stile-findings'])
  expect(await buttons($)).toEqual(['Review', 'Check again', 'Project 58%'])
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const texts = await paneText($, surface)
    // The kit reads a Progress bar as its label and figure
    for (const bar of ['overall    58%', 'adoption   60%', 'compliance 50%', 'a11y       100%']) expect(texts).toContain(bar)
    expect(texts).toContain('tokens     no data')
    expect(texts).toContain('1 error, 60 warnings in 9 of 90 files')
    expect(texts).toContain('1 file could not be read')
    expect(texts).toContain('and 12 more')
    expect(texts).toContain('error in src/broken.tsx')
    expect(texts.some(text => /^Scanned \d\d:\d\d$/.test(text))).toBe(true)
  }
  // The tabs switch what the pane shows
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'changes' })
  await ui.unmount()
  expect(await paneText($)).toContain('#f97316')
})

test('a project scan that fails, and a CLI without one', async ($, on) => {
  const w = world(on)
  await start($)
  w.project = ''
  await press($, w, 'project')
  expect(await paneText($)).toContain('The project scan failed. Run npx --no-install stile scan to see why.')
  w.stderr = '--json needs --changed. For a full scan, use the "json" reporter'
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'pane-scan' })
  await w.clock.settle()
  await ui.unmount()
  expect(await paneText($)).toContain('A project scan needs a newer @stile/cli: npm i -D @stile/cli@latest')
})

test('a project scan is given up after two minutes', async ($, on) => {
  const w = world(on)
  await start($)
  w.scanDelay = 600_000
  await press($, w, 'project')
  await w.clock.advance(120_000)
  await w.clock.settle()
  expect(await paneText($)).toContain('The project scan failed. Run npx --no-install stile scan to see why.')
})

test('the row drops Scan project for Details rather than wrap', async ($, on) => {
  const w = world(on)
  w.stdout = report([OLD])
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(await buttons($, 76)).toEqual(['Check again', 'Details'])
  w.stdout = report([NEW])
  await bash($, w, SCAN)
  expect(await buttons($, 76)).toEqual(['Review', 'Check again'])
  for (const surface of ['desktop', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ key: 'review' })).toBeDefined()
    await ui.unmount()
  }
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
  expect(await row($)).toBe('Stile  No UI changes yet')
  await bash($, w, SED, { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  1 file changed, not checked')
})

test('no git: the row says so, without a button', async ($, on) => {
  const w = world(on)
  w.hasGit = false
  await start($)
  await bash($, w, `${SED}; ${SCAN}`, { 'src/A.tsx': '1' })
  expect(await row($)).toBe('Stile  Needs git to check changes')
  expect(await buttons($)).toEqual(['Scan project'])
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
  expect(await row($)).toBe('Stile  Clean: no new values without a token')
  w.stdout = report([], [{ file: 'src/A.tsx', source: 'jsx', message: 'x' }])
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  Check failed')
  w.stdout = ''
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  Check failed')
  // What 0.3.1 answers
  w.stderr = "error: unknown option '--json'\n"
  await bash($, w, SCAN)
  expect(await row($)).toBe('Stile  Needs @stile/cli 0.4.0 or later')
})

test('/clear starts the count again, and a survey hides the row', async ($, on) => {
  const w = world(on)
  await start($)
  await bash($, w, SED, { 'src/A.tsx': '1' })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await ui.unmount()
  await $.session.end({ reason: 'clear' } as any)
  expect(await row($)).toBe('Stile  No UI changes yet')
  await bash($, w, 'ls')
  expect(await row($)).toBe('Stile  No UI changes yet')
  await bash($, w, SED, { 'src/A.tsx': '2' })
  expect(await row($)).toBe('Stile  1 file changed, not checked')
})
