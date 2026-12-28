export type StileLiveState = {
  cwd: string
  base: string
  hasConfig: boolean
  edited: string[]
  /** null: not checked. 'old': the project's Stile has no --json. */
  result: number | 'failed' | 'old' | null
  isStale: boolean
  /** Count edits and resets, so a check that was overtaken knows it */
  edits: number
  resets: number
}

declare module 'claude-code' {
  interface PluginState {
    'stile-live': { session: StileLiveState }
  }
}
