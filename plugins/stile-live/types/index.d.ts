export type Finding = {
  file: string
  line?: number
  severity: 'error' | 'warn' | 'info'
  message: string
  /** For a value: the value and what it is, such as "color" */
  value?: string
  category?: string
}

export type ProjectScan = {
  /** Name and 0 to 1, or null for no data; "overall" first */
  scores: [string, number | null][]
  errors: number
  warnings: number
  files: number
  withFindings: number
  unread: number
  top: [string, number][]
  found: Finding[]
  total: number
  /** When it ran, in ms since the epoch */
  at: number
}

export type StileLiveState = {
  cwd: string
  hasConfig: boolean
  /** The commit changes are counted from; '' without stile.config.js or git */
  base: string
  /** Path to content hash. "start": what already differed from "base" when it was taken */
  start: Record<string, string>
  /** Changed this session, as of the last look */
  changed: Record<string, string>
  /** "changed" at the last check */
  checked: Record<string, string>
  /** null: not checked. 'old': the project's Stile has no --json. */
  result: number | 'failed' | 'old' | null
  /** The first of the findings behind the number, and how many files they are in */
  found: Finding[]
  files: number
  /** 'old': the project's Stile prints no JSON for a whole project */
  project: ProjectScan | 'failed' | 'old' | null
  isScanning: boolean
  /** The pane's part on show */
  tab: 'changes' | 'project'
  /** The last check covered all uncommitted changes, not only this session's */
  isUncommitted: boolean
  isChecking: boolean
  /** Counts /clear and /resume, so that work begun before one is dropped */
  resets: number
}

declare module 'claude-code' {
  interface PluginState {
    'stile-live': { changes: StileLiveState }
  }
}
