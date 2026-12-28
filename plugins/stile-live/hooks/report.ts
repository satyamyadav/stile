// What the mod keeps of `stile scan --json`: counts and the first findings, never all of them
import type { Finding, ProjectScan } from '../types'

export const SHOWN = 50
const TOP = 5
const RANK = { error: 0, warn: 1, info: 2 } as const

type Raw = Finding & { added?: boolean; data?: { value?: string; category?: string; token?: string } }

const kept = (one: Raw): Finding => ({
  file: one.file, line: one.line, severity: one.severity, message: one.message, value: one.data?.value, category: one.data?.category,
})

/** New values without a token in "paths" (all files without one). null: one of those files could not be read */
export function changesIn(stdout: string, paths: string[]) {
  const report = JSON.parse(stdout)
  const isIn = (file: string) => !paths.length || paths.some(path => path === file || path.endsWith(`/${file}`))
  if (report.errors.some((error: { file: string }) => isIn(error.file))) return null
  const values: Raw[] = report.findings.filter(
    (one: Raw & { rule: string }) => one.rule === 'tokens' && one.added && !one.data?.token && isIn(one.file),
  )
  return {
    result: values.length,
    files: new Set(values.map(one => one.file)).size,
    found: values.slice(0, SHOWN).map(kept),
  }
}

export function projectIn(stdout: string, at: number): ProjectScan {
  const report = JSON.parse(stdout)
  if (report.partial !== false) throw new Error('Not a project scan')
  const { overall, adoption, tokens, compliance, custom = {} } = report.scores
  const findings: Raw[] = [...report.findings].sort((a, b) => RANK[a.severity as 'warn'] - RANK[b.severity as 'warn'])
  const perFile = new Map<string, number>()
  for (const { file } of findings) perFile.set(file, (perFile.get(file) ?? 0) + 1)
  return {
    scores: Object.entries({ overall, adoption, tokens, compliance, ...custom }) as ProjectScan['scores'],
    errors: report.counts.errors,
    warnings: report.counts.warnings,
    files: report.counts.checkedFiles,
    withFindings: perFile.size,
    unread: report.errors.length,
    top: [...perFile].sort((a, b) => b[1] - a[1]).slice(0, TOP),
    found: findings.slice(0, SHOWN).map(kept),
    total: findings.length,
    at,
  }
}
