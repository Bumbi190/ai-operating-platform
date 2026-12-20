import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import ts from 'typescript'

// Exercise the real collector parser with synthetic credentials and fixtures only.
function compile(file) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  return compileFunction(outputText, ['exports', 'require', 'process', 'fetch'])
}
const collector = compile('../collectors/handlarborsen-marketplace.ts')
const v3reader = compile('../project-analytics/handlarborsen-real-dealer-v3.ts')
const isolation = compile('../isolation.ts')
const car = compile('./live-car-market.ts')
const live = new AbortController().signal
const secret = 'not-a-real-credential-'.repeat(2)
const ago = (ms) => new Date(Date.now() - ms).toISOString()
const source = 'https://www.handlarborsen.se/api/internal/atlas-metrics?schema_version='
function fixture(token = secret) {
  const calls = []
  const env = { HANDLARBORSEN_METRICS_TOKEN: token }
  const binding = {}
  const project = { mode: 'observer' }
  const handlers = {}
  const request = async (url, options) => {
    calls.push({ url, options })
    if (url === source + '2') return handlers.v2()
    if (url === source + '3') return handlers.v3()
    throw Error('unexpected URL')
  }
  const deps = {
    'server-only': {},
    './types': { BaseCollector: class {} },
    '../collectors/handlarborsen-marketplace': binding,
  }
  const load = (fn, api = {}) => {
    fn(
      api,
      (key) => {
        assert.ok(Object.hasOwn(deps, key), key)
        return deps[key]
      },
      { env },
      request,
    )
    return api
  }
  load(collector, binding)
  deps['@/lib/atlas/collectors/handlarborsen-marketplace'] = binding
  deps['@/lib/atlas/isolation'] = load(isolation)
  deps['../project-analytics/handlarborsen-real-dealer-v3'] = load(v3reader)
  Object.assign(project, { id: binding.HANDLARBORSEN_PROJECT_ID, slug: binding.HANDLARBORSEN_PROJECT_SLUG })
  const { readCarMarket } = load(car)
  const v2 = {
    status: 'ok',
    observed_at: ago(1000),
    schema_version: 2,
    definition_id: 'handlarborsen-production-v2',
    data_scope: 'production_excluding_quarantined_test',
    window_hours: 24,
    excluded_test_organisations: 1,
    metrics: Object.fromEntries(
      binding.MARKETPLACE_METRIC_KEYS.map((key, i) => [key, { status: 'ok', value: i < 2 ? 8888 : i + 1 }]),
    ),
  }
  const v3 = {
    status: 'ok',
    schema_version: 3,
    observed_at: ago(1500),
    definition_id: 'handlarborsen-real-external-v3',
    data_scope: 'classified_real_external_dealers',
    window_hours: 24,
    excluded_test_organisations: 1,
    excluded_internal_organisations: 2,
    unclassified_organisations: 3,
    metrics: {
      companies_registered_total: { status: 'ok', value: 5 },
      companies_verified_total: { status: 'ok', value: 4 },
    },
  }
  handlers.v2 = () => Response.json(v2)
  handlers.v3 = () => Response.json(v3)
  return { read: (signal = live) => readCarMarket(project, signal), project, handlers, v2, v3, calls }
}
test('fixed-host GET, explicit v2/v3 and independent dealer and vehicle populations', async () => {
  const { read, calls, v2, v3 } = fixture()
  v3.extra = 'never expose this'
  const result = await read()
  assert.deepEqual(result, {
    source: 'Handlarbörsen',
    partial: false,
    dealers: {
      observedAt: v3.observed_at,
      scope: 'classified_real_external_dealers',
      registered: 5,
      verified: 4,
      unclassified: 3,
    },
    inventory: {
      observedAt: v2.observed_at,
      scope: 'excludes_only_quarantined_tests',
      activeVehicles: 3,
      reservedVehicles: 4,
      newVehicles24h: 5,
      bidsTotal: 6,
      bids24h: 7,
      interests24h: 8,
      offers24h: 9,
      dealsTotal: 10,
      deals24h: 11,
    },
  })
  assert.deepEqual(calls.map((c) => c.url).sort(), [source + '2', source + '3'])
  for (const { options } of calls) {
    assert.equal(options.headers.authorization, 'Bearer ' + secret)
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.method, 'GET')
    assert.equal(options.body, undefined)
    assert.ok(options.signal)
  }
})
test('unowned identities, disabled projects, missing credentials and cancelled calls never fetch', async () => {
  for (const patch of [{ id: 'foreign' }, { slug: 'foreign' }, { mode: 'hibernate' }, { mode: null }]) {
    const f = fixture()
    Object.assign(f.project, patch)
    assert.equal(await f.read(), null)
    assert.equal(f.calls.length, 0)
  }
  const missing = fixture('')
  assert.equal(await missing.read(), null)
  assert.equal(missing.calls.length, 0)
  const f = fixture()
  assert.equal(await f.read(AbortSignal.abort()), null)
  assert.equal(f.calls.length, 0)
})
test('no legacy fallback or relabelling of mixed test accounts', async () => {
  const f = fixture()
  f.v2.schema_version = 1
  delete f.v2.data_scope
  delete f.v2.definition_id
  delete f.v2.excluded_test_organisations
  f.v3.data_scope = 'legacy_all_organisations'
  assert.equal(await f.read(), null)
  assert.equal(f.calls.length, 2)
})
test('keep known zeros, withhold unavailable counts and never infer real dealers from v2', async () => {
  const f = fixture()
  f.project.mode = 'active'
  f.v2.metrics.vehicles_reserved = { status: 'ok', value: 0 }
  f.v2.metrics.bids_last_24h = { status: 'unavailable', value: null, reason: 'query_failed' }
  f.v3.metrics.companies_verified_total.value = 6
  const report = await f.read()
  assert.equal(report.partial, true)
  assert.equal(report.dealers, null)
  assert.equal(report.inventory.reservedVehicles, 0)
  assert.equal(report.inventory.bids24h, null)
  assert.equal(report.inventory.bidsTotal, 6)
  assert.equal('companies_registered_total' in report.inventory, false)
})
test('unknown, oversized, malformed or stale responses never yield invented values', async () => {
  const f = fixture()
  f.v2.observed_at = ago(11 * 60_000)
  f.v3.observed_at = ago(27 * 3600_000)
  assert.equal(await f.read(), null)
  f.handlers.v2 = () => new Response('x'.repeat(17000))
  f.handlers.v3 = () => new Response('not json')
  assert.equal(await f.read(), null)
  f.handlers.v2 = () => new Response('', { status: 401 })
  f.handlers.v3 = () => {
    throw Error(secret)
  }
  assert.equal(await f.read(), null)
})
test('dealer data survives a missing inventory source, but abort discards both', async () => {
  const f = fixture()
  f.handlers.v2 = () => new Response(null, { status: 404 })
  const result = await f.read()
  assert.equal(result.inventory, null)
  assert.equal(result.dealers.verified, 4)
  assert.equal(result.partial, true)
  const ac = new AbortController()
  f.handlers.v2 = () => new Promise(() => {})
  const call = f.read(ac.signal)
  ac.abort()
  assert.equal(await call, null)
  assert.ok(f.calls.slice(-2).every((c) => c.options.signal.aborted))
})
