// The git part, free of `$` so that real-git.mjs can run it against a real repository

export type Run = (argv: string[], stdin?: string) => Promise<{ exitCode: number; stdout: string }>
/** Path from the session folder to the hash of what is in it */
export type Files = Record<string, string>

const UI_FILE = /\.(tsx|jsx|css|scss)$/

async function output(run: Run, argv: string[], stdin?: string) {
  // No optional locks: these run beside Claude's own git commands
  const ran = await run(['git', '--no-optional-locks', ...argv], stdin)
  if (ran.exitCode !== 0) throw new Error(`git ${argv[0]} failed`)
  return ran.stdout
}

export async function head(run: Run) {
  return (await output(run, ['rev-parse', 'HEAD'])).trim()
}

/** UI files under "cwd" that differ from "base" or are untracked and not ignored. Deleted ones are left out */
export async function differing(run: Run, cwd: string, base: string): Promise<Files> {
  const lists = [
    await output(run, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', '--relative', base, '--']),
    await output(run, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]
  // hash-object takes one path a line, so a name with a line break is left out
  const paths = lists.join('').split('\0').filter(path => UI_FILE.test(path) && !path.includes('\n'))
  if (!paths.length) return {}
  // Absolute: hash-object would read relative names from the top of the repository
  const hashes = (await output(run, ['hash-object', '--stdin-paths'], paths.map(path => `${cwd}/${path}\n`).join('')))
    .split('\n')
  return Object.fromEntries(paths.map((path, i) => [path, hashes[i]!]))
}

/** What differs now and did not already, in the same way, when the session began */
export function since(start: Files, now: Files): Files {
  return Object.fromEntries(Object.entries(now).filter(([path, hash]) => start[path] !== hash))
}

export function isSame(a: Files, b: Files) {
  const paths = Object.keys(a)
  return paths.length === Object.keys(b).length && paths.every(path => a[path] === b[path])
}
