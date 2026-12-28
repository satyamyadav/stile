// The drawing: the row above the prompt and the pane. No `$` here; register.tsx hands in what a press does
import type { ElementTable, RenderSurface } from 'claude-code'

import type { Finding, ProjectScan, StileLiveState } from '../types'
import { isSame } from './changed'

export type Actions = {
  check: () => void
  scan: () => void
  open: (tab: StileLiveState['tab']) => void
  close: () => void
}
type UI = ElementTable<RenderSurface>
type Status = { text: string; short?: string; color?: 'success' | 'warning' | 'error'; step?: 'check' | 'review' | 'again' }

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** What the changes of this session come to, in a few words */
export function status({ base, changed, checked, result, files, isUncommitted, isChecking, isScanning }: StileLiveState): Status {
  if (isChecking) return { text: 'Checking...' }
  if (isScanning) return { text: 'Scanning the project...' }
  if (!base) return { text: 'Needs git to check changes' }
  const count = Object.keys(changed).length
  const isStale = !isSame(changed, checked)
  // Only a count of this session's files still says something once they have moved on
  const isOutdated = isStale ? isUncommitted || typeof result !== 'number' : !count && !isUncommitted
  if (result === null || isOutdated) {
    return { text: count ? `${plural(count, 'file')} changed, not checked` : 'No UI changes yet', step: 'check' }
  }
  if (result === 'failed') return { text: 'Check failed', color: 'error', step: 'again' }
  if (result === 'old') return { text: 'Needs @stile/cli 0.4.0 or later', step: 'again' }
  if (!result) {
    if (isStale) return { text: 'No new values, edited since', step: 'again' }
    const text = isUncommitted ? 'Uncommitted changes are clean' : 'Clean: no new values without a token'
    return { text, color: 'success', step: 'again' }
  }
  // "short" is for a row too narrow for "text"
  const [text, short] = isUncommitted
    ? [`${plural(result, 'uncommitted value')} without a token`, plural(result, 'uncommitted value')]
    : isStale
      ? [`${plural(result, 'value')} without a token, edited since`, `${plural(result, 'value')}, edited since`]
      : [`${plural(result, 'new value')} without a token in ${plural(files, 'file')}`, `${plural(result, 'new value')} without a token`]
  return { text, short, color: 'warning', step: 'review' }
}

export function row(ui: UI, state: StileLiveState, columns: number, on: Actions) {
  const { Box, Button, Text } = ui
  const { text, short = text, color, step } = status(state)
  const isBusy = state.isChecking || state.isScanning
  const overall = typeof state.project === 'object' ? state.project?.scores[0]?.[1] : undefined

  type Choice = { key: string; label: string; press: () => void; isPrimary?: boolean }
  const main: Choice[] = []
  if (step === 'review') main.push({ key: 'review', label: 'Review', press: () => on.open('changes'), isPrimary: true })
  if (step) {
    const label = step === 'check' ? 'Check' : 'Check again'
    main.push({ key: 'check', label, press: on.check, isPrimary: step === 'check' && Object.keys(state.changed).length > 0 })
  }
  const project: Choice = state.project
    ? { key: 'project', label: typeof overall === 'number' ? `Project ${Math.round(overall * 100)}%` : 'Project', press: () => on.open('project') }
    : { key: 'project', label: 'Scan project', press: on.scan }
  // "● Stile  " and the text, then a space and "[ label ]" for each button
  const fits = (choices: Choice[]) =>
    10 + text.length + choices.reduce((sum, one) => sum + one.label.length + 5, 0) <= columns
  // Where the project button has no room, it is in the pane, which Review or Details opens
  const details: Choice = { key: 'details', label: 'Details', press: () => on.open('project') }
  const choices = isBusy
    ? []
    : fits([...main, project])
      ? [...main, project]
      : step === 'review' ? main : [...main, details]

  return (
    <Box gap={2}>
      <Box flexShrink={0}>
        <Text color={color} dimColor={!color}>{'● '}</Text>
        <Text bold>Stile</Text>
      </Box>
      <Box flexGrow={0} flexShrink={1}>
        <Text wrap="truncate-end">{fits(choices) ? text : short}</Text>
      </Box>
      <Box flexShrink={0} gap={1}>
        {choices.map(one => (
          <Button key={one.key} label={one.label} variant={one.isPrimary ? 'primary' : 'secondary'} autoFocus={one.isPrimary || undefined} onPress={one.press} />
        ))}
      </Box>
    </Box>
  )
}

/** Findings by file: the path once, then a line each */
function byFile(ui: UI, found: Finding[], isNewValues: boolean) {
  const { Box, Text } = ui
  const files = [...new Set(found.map(one => one.file))]
  return files.map(file => (
    <Box flexDirection="column" marginTop={1}>
      <Text bold wrap="truncate-start">{file}</Text>
      {found.filter(one => one.file === file).map(one => (
        <Box gap={1} paddingLeft={2}>
          <Box flexShrink={0}><Text dimColor>{one.line ? `line ${one.line}` : ''}</Text></Box>
          {isNewValues && one.value ? (
            <Box gap={1}>
              <Text color="warning" bold>{one.value}</Text>
              <Text dimColor>{one.category ?? ''}</Text>
            </Box>
          ) : (
            <Text color={one.severity === 'error' ? 'error' : one.severity === 'warn' ? 'warning' : undefined}>{one.severity}</Text>
          )}
          {!(isNewValues && one.value) && <Text wrap="wrap">{one.message}</Text>}
        </Box>
      ))}
    </Box>
  ))
}

function changesPart(ui: UI, state: StileLiveState) {
  const { Box, Text } = ui
  const { text, step } = status(state)
  const isShown = typeof state.result === 'number' && (step === 'review' || step === 'again')
  return (
    <Box flexDirection="column">
      <Text>{text}</Text>
      {isShown && byFile(ui, state.found, true)}
      {isShown && (state.result as number) > state.found.length && (
        <Text dimColor>{`and ${(state.result as number) - state.found.length} more`}</Text>
      )}
    </Box>
  )
}

function scores(ui: UI, project: ProjectScan) {
  const { Box, Progress, Text } = ui
  return (
    <Box flexDirection="column">
      {project.scores.map(([name, value]) =>
        value === null ? (
          <Text dimColor>{`${name.padEnd(10)} no data`}</Text>
        ) : (
          <Progress label={name.padEnd(10)} value={value} />
        ),
      )}
    </Box>
  )
}

function projectPart(ui: UI, { project, isScanning }: StileLiveState) {
  const { Box, Text } = ui
  if (isScanning) return <Text>Scanning the project...</Text>
  if (!project) {
    return (
      <Box flexDirection="column">
        <Text wrap="wrap">Scan the whole project to see its scores.</Text>
      </Box>
    )
  }
  if (typeof project === 'string') {
    return (
      <Text color="error" wrap="wrap">
        {project === 'old'
          ? 'A project scan needs a newer @stile/cli: npm i -D @stile/cli@latest'
          : 'The project scan failed. Run npx --no-install stile scan to see why.'}
      </Text>
    )
  }
  const time = new Date(project.at).toTimeString().slice(0, 5)
  return (
    <Box flexDirection="column">
      {scores(ui, project)}
      <Box marginTop={1} flexDirection="column">
        <Text wrap="wrap">{`${plural(project.errors, 'error')}, ${plural(project.warnings, 'warning')} in ${project.withFindings} of ${plural(project.files, 'file')}`}</Text>
        {project.unread > 0 && <Text color="warning">{`${plural(project.unread, 'file')} could not be read`}</Text>}
      </Box>
      {project.top.length > 0 && (
        <Box marginTop={1} flexDirection="column">
          <Text bold>Most findings</Text>
          {project.top.map(([file, count]) => (
            <Box gap={1} paddingLeft={2}>
              <Box flexShrink={0}><Text dimColor>{String(count)}</Text></Box>
              <Text wrap="truncate-start">{file}</Text>
            </Box>
          ))}
        </Box>
      )}
      {byFile(ui, project.found, false)}
      {project.total > project.found.length && <Text dimColor>{`and ${project.total - project.found.length} more`}</Text>}
      <Box marginTop={1} flexDirection="column">
        <Text dimColor>{`Scanned ${time}`}</Text>
        <Text dimColor wrap="wrap">Not saved. Run stile scan to save it and update your dashboard.</Text>
      </Box>
    </Box>
  )
}

export function pane(ui: UI, state: StileLiveState, on: Actions) {
  const { Box, Button } = ui
  const isBusy = state.isChecking || state.isScanning
  const action =
    state.tab === 'changes'
      ? state.base && { key: 'pane-check', label: state.result === null ? 'Check' : 'Check again', press: on.check }
      : { key: 'pane-scan', label: state.project ? 'Scan again' : 'Scan project', press: on.scan }
  return (
    <Box flexDirection="column">
      <Box gap={1} marginBottom={1} flexWrap="wrap">
        {(['changes', 'project'] as const).map(tab => (
          <Button
            key={tab}
            label={tab === 'changes' ? 'Changes' : 'Project'}
            variant={state.tab === tab ? 'primary' : 'secondary'}
            dimColor={state.tab !== tab}
            onPress={() => on.open(tab)}
          />
        ))}
        {!isBusy && action && <Button key={action.key} label={action.label} autoFocus onPress={action.press} />}
      </Box>
      {state.tab === 'changes' ? changesPart(ui, state) : projectPart(ui, state)}
      <Box marginTop={1}>
        <Button key="close" label="Close" role="dismiss" onPress={on.close} />
      </Box>
    </Box>
  )
}
