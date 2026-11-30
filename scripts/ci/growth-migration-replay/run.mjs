import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { repo: { type: 'string' }, out: { type: 'string' }, 'client-node': { type: 'string' } },
})
assert(values.out, '--out must name a fresh receipt directory')
const repo = path.resolve(values.repo ?? process.cwd())
const out = path.resolve(values.out)
fs.mkdirSync(out)
const source = import.meta.dirname
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const hash = file => sha(fs.readFileSync(file))
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const sourceHash = 'f0fb3e4cc403e7698d90db45aed4691d0c4a49e697992df3a85a42b522abe971'
const planHash = 'a149dd579fa3fddca015e24d5fc831a5602e47d72bc01e2bc677b10a19a2b1e1'
const expectedLedger = '358e8621396d3457dde41712209ae698b3a34f380b9bab34cb177728c91cbc96'
const serverDigest = 'sha256:c141fd17ac6a76c4323e90b3aee8ff1a23d2e89e547c2b963cfadc309c079cc2'
const serverRepository = process.env.GITHUB_ACTIONS === 'true' ? 'docker.io/supabase/postgres' : 'public.ecr.aws/supabase/postgres'
const serverImage = serverRepository + '@' + serverDigest
const clientImage = 'docker.io/library/postgres@sha256:ca0bd484cb98bf4b24eb1010e73fb3fcbd6714d240fbc1a10eea5b7dbecb641d'
const windows = process.platform === 'win32'
const docker = windows ? 'C:/Program Files/Docker/Docker/resources/bin/docker.exe' : 'docker'
const endpoint = windows ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'
const environment = { ...process.env }
for (const name of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH']) delete environment[name]
const id = 'growth-replay-' + randomUUID().slice(0, 12)
const volume = id + '-socket'
const label = 'omnira.growth-replay=' + id
const data = '/var/lib/postgresql/data/fixture'
const ownedContainers = []
const report = { releaseGo: false, planSha256: planHash, sourceManifestSha256: sourceHash, pass: false, cleaned: false }
let ownsVolume = false
let ready = false
let server

function exec(command, args, timeout = 45000, binary = false) {
  const result = spawnSync(command, args, {
    cwd: repo, env: environment, encoding: binary ? undefined : 'utf8',
    timeout, maxBuffer: 24 * 1024 * 1024, windowsHide: true,
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, String(result.stderr).slice(-1800))
  return binary ? result.stdout : result.stdout.trim()
}
const call = (args, timeout) => exec(docker, ['--host', endpoint, ...args], timeout)
const git = (...args) => exec('git', ['--no-optional-locks', '-C', repo, ...args])
const newFile = (name, contents) => fs.writeFileSync(path.join(out, name), contents, { flag: 'wx' })

function verifiedInputs() {
  assert.equal(hash(path.join(source, 'canonical-sql-inputs.json')), sourceHash)
  assert.equal(hash(path.join(source, 'replay-plan.v1.json')), planHash)
  const manifest = read(path.join(source, 'canonical-sql-inputs.json'))
  const plan = read(path.join(source, 'replay-plan.v1.json'))
  assert.equal(plan.head, manifest.head)
  assert.equal(plan.postgresImage, serverDigest)
  assert.equal(plan.sourceManifestSha256, sourceHash)
  assert.equal(plan.order.length, 218)
  assert.equal(manifest.source.length, 219)
  assert.equal(plan.fixtureSha256, hash(path.join(source, 'fixture.sql')))
  assert.equal(plan.pauseProbeSha256, hash(path.join(source, 'pause-probe.sql')))
  assert.equal(plan.targetPoliciesSha256, hash(path.join(source, 'targets.json')))
  report.sourceHead = manifest.head
  report.checkoutHead = git('rev-parse', 'HEAD')
  if (process.env.GITHUB_SHA) assert.equal(report.checkoutHead, process.env.GITHUB_SHA)
  const bootstrap = 'packages/db/full_schema_run_in_supabase.sql'
  const dirs = ['supabase/migrations', 'apps/web/supabase/migrations']
  const records = git('ls-tree', '-rz', 'HEAD', '--', bootstrap, ...dirs).split('\x00').filter(Boolean)
  const actual = new Map(records.flatMap(record => {
    const match = record.match(/^100644 blob ([a-f0-9]{40})\t([^\r\n]+)$/)
    assert(match, 'Unexpected Git entry in SQL input')
    return match[2] === bootstrap || (dirs.includes(path.posix.dirname(match[2])) && match[2].endsWith('.sql'))
      ? [[match[2], match[1]]] : []
  }))
  assert.deepEqual([...actual.keys()].sort(), manifest.source.map(x => x.file).sort())
  const stage = path.join(out, 'git-sql')
  for (const entry of manifest.source) {
    assert.equal(actual.get(entry.file), entry.blob, entry.file)
    const bytes = exec('git', ['--no-optional-locks', '-C', repo, 'cat-file', 'blob', entry.blob], 45000, true)
    assert.equal(sha(bytes), entry.sha256, entry.file)
    const destination = path.join(stage, entry.file)
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.writeFileSync(destination, bytes, { flag: 'wx' })
  }
  return stage
}

function createContainer(name, image, memory) {
  const info = JSON.parse(call(['image', 'inspect', image]))[0]
  assert.equal(info.Os, 'linux')
  assert.equal(info.Architecture, 'amd64')
  const container = call(['create', '--name', id + '-' + name, '--label', label, '--pull', 'never',
    '--network', 'none', '--no-healthcheck', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--pids-limit', '256', '--restart', 'no', '--log-driver', 'local', '--log-opt', 'max-size=2m',
    '--user', 'postgres', '--memory', memory, '--cpus', '2',
    '--tmpfs', '/var/lib/postgresql/data:rw,size=2147483648,mode=1777',
    '--mount', 'type=volume,source=' + volume + ',target=/fixture-socket',
    '--entrypoint', '/bin/sh', image, '-c', 'exec sleep 900'])
  assert.match(container, /^[a-f0-9]{64}$/)
  ownedContainers.push(container)
  const details = JSON.parse(call(['container', 'inspect', container]))[0]
  assert.equal(details.Image, info.Id)
  assert.equal(details.Config.Labels['omnira.growth-replay'], id)
  assert.equal(details.HostConfig.NetworkMode, 'none')
  assert.equal(details.HostConfig.Privileged, false)
  assert.equal((details.HostConfig.Binds ?? []).length, 0)
  assert.equal(Object.keys(details.HostConfig.PortBindings ?? {}).length, 0)
  assert(details.HostConfig.CapDrop.includes('ALL'))
  assert(details.HostConfig.SecurityOpt.includes('no-new-privileges'))
  assert(details.Mounts.every(mount => mount.Type === 'tmpfs'
    || (mount.Type === 'volume' && mount.Name === volume && mount.Destination === '/fixture-socket')))
  assert.equal(details.Mounts.filter(mount => mount.Type === 'volume').length, 1)
  call(['start', container])
  return container
}

try {
  const stage = verifiedInputs()
  assert.match(call(['info', '--format', '{{.OSType}} {{.Architecture}}']), /^linux (x86_64|amd64)$/)
  assert.equal(call(['volume', 'create', '--label', label, volume]), volume)
  ownsVolume = true
  const volumeInfo = JSON.parse(call(['volume', 'inspect', volume]))[0]
  assert.equal(volumeInfo.Labels['omnira.growth-replay'], id)
  assert.equal(volumeInfo.Driver, 'local')
  assert.equal(Object.keys(volumeInfo.Options ?? {}).length, 0)
  server = createContainer('server', serverImage, '2g')
  const client = createContainer('client', clientImage, '1g')
  call(['exec', '--user', '0', server, 'chmod', '0777', '/fixture-socket'])
  call(['exec', server, 'initdb', '-D', data, '-U', 'postgres', '--auth-local=trust',
    '--auth-host=scram-sha-256', '--locale=C', '--encoding=UTF8'], 90000)
  call(['exec', server, 'pg_ctl', '-D', data, '-l', '/tmp/growth-postgres.log', '-o',
    "-h '' -p 5432 -k /fixture-socket -c unix_socket_permissions=0777 -c max_prepared_transactions=0 "
    + '-c max_connections=24 -c shared_buffers=64MB -c shared_preload_libraries=pg_cron,pg_net '
    + '-c pg_net.database_name=postgres -c cron.database_name=growth_historical_replay -c cron.launch_active_jobs=off',
    '-w', 'start'], 90000)
  ready = true
  call(['exec', '--user', '0', client, 'mkdir', '-p', '/proof/root', '/proof/results'])
  call(['exec', '--user', '0', client, 'chmod', '0777', '/proof', '/proof/results'])
  call(['cp', stage.replaceAll('\\', '/') + '/.', client + ':/proof/root'], 90000)
  for (const file of ['verify-sql.mjs', 'fixture.sql', 'targets.json', 'pause-probe.sql', 'replay-plan.v1.json', 'canonical-sql-inputs.json']) {
    const target = file === 'canonical-sql-inputs.json' ? 'current-inputs.json' : file
    call(['cp', path.join(source, file), client + ':/proof/' + target])
  }
  if (windows) assert(values['client-node'], 'Supply the cached Linux Node executable with --client-node')
  let node = path.resolve(values['client-node'] ?? process.execPath)
  if (!windows) {
    const executable = path.join(out, 'client-node')
    fs.copyFileSync(node, executable, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(executable, 0o755)
    node = executable
  }
  call(['cp', node, client + ':/proof/node'], 90000)
  if (windows) call(['exec', '--user', '0', client, 'chmod', '755', '/proof/node'])
  report.serverImage = serverImage
  report.clientNode = call(['exec', client, '/proof/node', '--version'])
  let result
  try {
    result = call(['exec', '--user', 'postgres', client, '/proof/node', '/proof/verify-sql.mjs'], 480000)
    newFile('replay-stdout.txt', result + '\n')
  } finally {
    fs.mkdirSync(path.join(out, 'linux-results'))
    call(['cp', client + ':/proof/results/.', path.join(out, 'linux-results')], 90000)
  }
  const resultDir = path.join(out, 'linux-results')
  const runtime = read(path.join(resultDir, 'sql-receipt.json'))
  report.runtime = runtime
  assert(runtime.pass && runtime.databaseRemoved)
  assert.equal(runtime.replayPlanSha256, planHash)
  assert.equal(runtime.sourceManifestHash, sourceHash)
  assert.equal(runtime.applied, 218)
  assert.equal(runtime.failed, 0)
  assert.equal(runtime.historicalPolicyObserved, 27)
  assert.equal(runtime.finalPolicies, 64)
  assert.equal(runtime.cronJobRuns, 0)
  assert.equal(runtime.queuedHttpRequests, 0)
  assert.equal(runtime.httpResponses, 0)
  report.ledgerSha256 = hash(path.join(resultDir, 'migration-ledger.json'))
  assert.equal(report.ledgerSha256, expectedLedger)
  report.pass = true
} catch (error) {
  report.error = error.message
} finally {
  const errors = []
  if (ready) {
    try { call(['exec', server, 'pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop'], 60000) }
    catch (error) { errors.push(error.message) }
  }
  for (const container of ownedContainers.reverse()) {
    try {
      const details = JSON.parse(call(['container', 'inspect', container]))[0]
      assert.equal(details.Id, container)
      assert.equal(details.Config.Labels['omnira.growth-replay'], id)
      call(['rm', '-f', '-v', container])
    } catch (error) { errors.push(error.message) }
  }
  if (ownsVolume) {
    try {
      const details = JSON.parse(call(['volume', 'inspect', volume]))[0]
      assert.equal(details.Labels['omnira.growth-replay'], id)
      call(['volume', 'rm', volume])
    } catch (error) { errors.push(error.message) }
  }
  report.cleaned = errors.length === 0
  if (errors.length) report.cleanupErrors = errors
  report.pass &&= report.cleaned
  newFile('receipt.json', JSON.stringify(report, null, 2) + '\n')
}
console.log(JSON.stringify({
  pass: report.pass, applied: report.runtime?.applied ?? null, failed: report.runtime?.failed ?? null,
  verifiedHistoricalPolicies: report.runtime?.historicalPolicyObserved ?? null, cleaned: report.cleaned,
  checkoutHead: report.checkoutHead, planSha256: report.planSha256, ledgerSha256: report.ledgerSha256,
  error: report.error, cleanupErrors: report.cleanupErrors,
}))
process.exitCode = report.pass ? 0 : 1