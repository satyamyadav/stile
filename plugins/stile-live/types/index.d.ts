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
  /** The first of the findings behind the number */
  found: { file: string; line: number; message: string }[]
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
