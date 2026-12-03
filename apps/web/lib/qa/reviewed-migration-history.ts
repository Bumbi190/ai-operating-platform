/** QA-only historical baseline. The CURRENT whole-corpus policy is still enforced. */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { inspectCanonicalMigrationFiles } from '../../scripts/migration-guard-policy.mjs'

export const M4_HISTORY_END = '20261004110000_m4b_licensed_bind.sql'
// Final reviewed M4 commit 950e153035d2e88069f411f5fd9993743b5a6861, not its earlier draft.
// Digest of ordered [filename, LF-normalized SQL SHA256] pairs, all 110 files.
const M4_HISTORY_SHA256 = 'aad376ef38667f1bf8e14680a59812446b30d49968c6eaab768f3b2b25a75f30'

export function reviewedM4History(migrationDir: string): string[] {
  const files = readdirSync(migrationDir).filter(f => f.endsWith('.sql')).sort()
  inspectCanonicalMigrationFiles(files) // no override of current counts or policy
  const prefix = files.filter(f => f <= M4_HISTORY_END)
  const rows = prefix.map(file => [file, createHash('sha256')
    .update(readFileSync(join(migrationDir, file), 'utf8').replace(/\r\n/g, '\n'))
    .digest('hex')])
  const actual = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  if (prefix.length !== 110 || actual !== M4_HISTORY_SHA256) {
    throw new Error('Reviewed 110-file M4 migration history changed; independent review required')
  }
  return prefix
}
