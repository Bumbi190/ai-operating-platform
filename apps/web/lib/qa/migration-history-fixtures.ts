import { createHash } from 'node:crypto'
import { inspectCanonicalMigrationFiles } from '../../scripts/migration-guard-policy.mjs'

export const AUTONOMY_CLOSEOUT = '20261004110000_m4b_licensed_bind.sql'
export const HUMAN_STORY_PROVENANCE = '20261024172905_human_story_start.sql'
const OFFICE_RELEASE_CLOSEOUT = '20261118093000_office_workflow_state.sql'

/** Fixture-only slice at a documented release, never the build guard's corpus. */
export function canonicalFilesThrough(files: readonly string[], lastFile: string): string[] {
  return files.filter(file => file.endsWith('.sql') && file <= lastFile).sort()
}

export const sha256FileNames = (files: readonly string[]) =>
  createHash('sha256').update([...files].sort().join('\n')).digest('hex')

/** Reproduce the November Office decision against the files it actually reviewed. */
export function officeReleaseRepositoryState(files: readonly string[]) {
  const reviewed = canonicalFilesThrough(files, OFFICE_RELEASE_CLOSEOUT)
  if (sha256FileNames(reviewed) !== 'b2de9640060d27182bb6d41e3b0e34f53ae557b9453940d6512b4702c2a7ee1b') {
    throw new Error('November Office release migration inventory changed')
  }
  return inspectCanonicalMigrationFiles(reviewed, { expectedCanonicalCount: 179, expectedEnforcedCount: 165 })
}
