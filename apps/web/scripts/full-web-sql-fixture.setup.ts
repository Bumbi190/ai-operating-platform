// CI-only setup. Runs before the test file imports any fixture-backed modules.
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { relative } from 'node:path'
import { expect } from 'vitest'

const fixture = 'omnira-website-build-test-20261014'
const label = 'atlas-live-build-20261014'

const runDocker = (args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 30_000 }).trim()

const testPath = expect.getState().testPath
if (!testPath) throw Error('Full Web SQL fixture needs the active Vitest file path')
const file = relative(process.cwd(), testPath).replaceAll('\\', '/')
const calendar = file.startsWith('lib/calendar/')
const needsCopy = /^(lib\/(website-build|social-launch|social-connections|project\/lifecycle)\/|lib\/qa\/website-build-drain\.test\.ts$)/.test(file)

if (calendar || needsCopy) {
  const template = process.env.OMNIRA_FULL_WEB_SQL_TEMPLATE ?? ''
  const containerId = process.env.OMNIRA_FULL_WEB_SQL_CONTAINER_ID ?? ''
  if (!/^website_test_[0-9]{13}$/.test(template) || !/^[0-9a-f]{64}$/.test(containerId))
    throw Error('Full Web SQL fixture requires an owned container and database template')

  const owned = runDocker([
    'inspect', '--format', '{{.Id}} {{index .Config.Labels "com.omnira.testplan"}}', fixture,
  ])
  if (owned !== containerId + ' ' + label) throw Error('Full Web SQL fixture ownership mismatch')

  if (needsCopy) {
    // All suites mutating seeded IDs must receive a fresh database. Container
    // cleanup removes every copy, even if a test file fails during collection.
    const database = 'website_test_' + Date.now() + process.pid + randomInt(100000, 1000000)
    runDocker(['exec', containerId, 'createdb', '-U', 'postgres', '--template', template, database])
    process.env.WEBSITE_BUILD_TEST_DATABASE_NAME = database
  }
  console.info('Full Web SQL fixture: ' + (calendar ? 'calendar-owned' : 'private-copy') + ' ' + file)
}
