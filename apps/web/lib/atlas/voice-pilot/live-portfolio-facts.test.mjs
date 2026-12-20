import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('./live-portfolio-facts.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const a = { id: 'private-a', slug: 'alpha' }
const b = { id: 'private-b', slug: 'beta' }
const hb = { id: 'private-hb', slug: 'handlarborsen' }
const hour = 3600000
const now = Date.parse('2026-12-20T12:00:00Z')
const ago = (hours) => new Date(now - hours * hour).toISOString()
const signal = new AbortController().signal

function fixture(tables = {}, report = null) {
  const calls = []
  const markets = []
  const db = {
    from(table) {
      const row = { table, filters: [] }
      calls.push(row)
      return {
        select(columns, options) {
          Object.assign(row, { columns, options })
          return this
        },
        in(key, ids) {
          if (key === 'project_id') row.scope = [key, ids]
          else {
            row.ids = ids
            row.filters.push((r) => ids.includes(r[key]))
          }
          return this
        },
        eq(key, value) {
          row.filters.push((r) => r[key] === value)
          return this
        },
        gte(key, value) {
          row.filters.push((r) => r[key] >= value)
          return this
        },
        lte(key, value) {
          row.filters.push((r) => r[key] <= value)
          return this
        },
        order(key, { ascending }) {
          row.order = [key, ascending]
          return this
        },
        limit(n) {
          row.limit = n
          return this
        },
        async abortSignal(signal) {
          row.signal = signal
          const rows = tables[table] ?? []
          if (typeof rows === 'function') return rows()
          const data = rows.filter(
            (r) => row.scope[1].includes(r.project_id) && row.filters.every((f) => f(r)),
          )
          if (row.order) data.sort((x, y) => y[row.order[0]].localeCompare(x[row.order[0]]))
          return { data: data.slice(0, row.limit), count: data.length, error: null }
        },
      }
    },
  }
  const modules = {
    'server-only': {},
    '../collectors/handlarborsen-marketplace': {
      HANDLARBORSEN_PROJECT_ID: hb.id,
      HANDLARBORSEN_PROJECT_SLUG: hb.slug,
    },
    '../project-analytics/handlarborsen-marketplace-read': {
      async loadHandlarborsenMarketplaceReport(project, scope, options) {
        markets.push({ project, scope, db: options.db })
        return report ? { status: 'ok', report } : { status: 'not_permitted' }
      },
    },
  }
  const api = {}
  compileFunction(outputText, ['exports', 'require', 'Date', 'AbortSignal'])(
    api,
    (name) => {
      assert.ok(Object.hasOwn(modules, name), name)
      return modules[name]
    },
    class extends Date {
      static now() {
        return now
      }
    },
    {
      any: (signals) => AbortSignal.any(signals),
      timeout() {
        const local = new AbortController()
        setTimeout(() => local.abort(), 50)
        return local.signal
      },
    },
  )
  return {
    calls,
    markets,
    db,
    read: (projects, abort = signal, clean) => api.portfolioFacts(db, projects, abort, clean),
  }
}

function snapshot(hours, active, mrr) {
  return {
    project_id: a.id,
    snapshot_date: ago(hours).slice(0, 10),
    captured_at: ago(hours),
    active_subscribers: active,
    new_subscribers: 4,
    trialing: 0,
    mrr_sek: mrr,
    revenue_month_sek: 0,
    currency: 'sek',
    raw: 'private-data',
  }
}

test('one projection per source, project isolation, published content and UTC windows', async () => {
  const post = { project_id: a.id, status: 'published', published_at: ago(1) }
  const f = fixture({
    runs: [
      { project_id: a.id, status: 'running' },
      { project_id: b.id, status: 'failed', created_at: ago(24) },
      { project_id: b.id, status: 'failed', created_at: ago(25) },
      { project_id: b.id, status: 'failed', created_at: ago(-1) },
    ],
    approvals: [
      { project_id: b.id, status: 'pending' },
      { project_id: b.id, status: 'approved' },
    ],
    workflows: [
      { project_id: a.id, active: true },
      { project_id: a.id, active: false },
    ],
    agents: [{ project_id: a.id }, { project_id: hb.id }],
    website_build_plans: [{ project_id: a.id, updated_at: ago(30) }],
    media_scripts: [post, { ...post, published_at: ago(169) }, { ...post, status: 'draft' }],
    website_content: [
      post,
      { ...post, content_type: 'article', published_at: ago(169) },
      { ...post, content_type: 'article', status: 'rejected' },
    ],
    revenue_snapshots: [snapshot(26, 3, 10.1), snapshot(2, 1, 21.3)],
  })
  const results = await f.read([a, b])
  assert.equal(results.size, 2)
  assert.equal(f.calls.length, 11)
  assert.equal(f.markets.length, 0)
  for (const call of f.calls) {
    assert.deepEqual(call.scope, ['project_id', [a.id, b.id]])
    assert.equal(call.limit, 1000)
    assert.equal(call.options.count, 'exact')
    assert.doesNotMatch(call.columns, /\*|raw|name|email|^id\b/)
    assert.ok(call.signal)
  }
  const first = results.get(a.id)
  assert.deepEqual(first, {
    asOf: ago(0),
    partial: false,
    running: 1,
    failed24h: 0,
    pendingApprovals: 0,
    activeWorkflows: 1,
    agents: 1,
    publishedMedia7d: 1,
    lastMediaAt: ago(1),
    publishedArticles7d: 0,
    lastArticleAt: ago(169),
    websitePlans: 1,
    lastPlanAt: ago(30),
    marketplace: null,
    subscriptions: {
      date: '2026-12-20',
      capturedAt: ago(2),
      ageHours: 2,
      stale: false,
      active: 1,
      trialing: 0,
      newMonthToDate: 4,
      mrrSek: 21.3,
      revenueMonthSek: 0,
      change: { previousDate: '2026-12-19', active: -2, trialing: 0, mrrSek: 11.2 },
    },
  })
  const second = results.get(b.id)
  assert.equal(second.subscriptions, null)
  assert.equal(second.pendingApprovals, 1)
  assert.equal(second.failed24h, 1)
  assert.equal(second.lastMediaAt, null)
  assert.doesNotMatch(JSON.stringify([...results.values()]), /private-/)
})

test('incomplete reads, malformed dates, unknown currency and wrong-project rows never become zero', async () => {
  const f = fixture({
    agents: Array(1001).fill({ project_id: a.id }),
    workflows: () => {
      throw new Error('private-error')
    },
    approvals: () => ({ data: [], count: 0, error: 'private-error' }),
    website_build_plans: () => ({ data: [{ project_id: b.id }], count: 1 }),
    media_scripts: [{ project_id: a.id, status: 'published', published_at: 'private-text' }],
    revenue_snapshots: [{ ...snapshot(1, null, 112), currency: 'usd' }],
  })
  const facts = (await f.read([a])).get(a.id)
  assert.equal(facts.partial, true)
  for (const field of ['agents', 'activeWorkflows', 'pendingApprovals', 'websitePlans', 'publishedMedia7d']) {
    assert.equal(facts[field], null, field)
  }
  assert.equal(facts.subscriptions.active, null)
  assert.equal(facts.subscriptions.mrrSek, null)
  assert.equal(facts.subscriptions.trialing, 0)
  assert.equal(facts.subscriptions.change, null)
  assert.equal(facts.running, 0)
  assert.doesNotMatch(JSON.stringify(facts), /private-/)
})

test('invalid latest snapshot cannot be replaced with previous data', async () => {
  const f = fixture({ revenue_snapshots: [{ ...snapshot(1, 1, 2), captured_at: 'bad' }, snapshot(26, 3, 4)] })
  const facts = (await f.read([a])).get(a.id)
  assert.equal(facts.partial, true)
  assert.equal(facts.subscriptions, null)
})

test('timeout preserves other sources, caller abort discards the whole result and empty scope does no I/O', async () => {
  const f = fixture({ agents: () => new Promise(() => {}) })
  assert.equal((await f.read([])).size, 0)
  assert.equal((await f.read([a], AbortSignal.abort())).size, 0)
  assert.equal(f.calls.length, 0)
  const facts = (await f.read([a])).get(a.id)
  assert.equal(facts.partial, true)
  assert.equal(facts.agents, null)
  assert.equal(facts.pendingApprovals, 0)
  const controller = new AbortController()
  const pending = f.read([a], controller.signal)
  controller.abort()
  assert.equal((await pending).size, 0)
})

function report(v2) {
  return {
    state: 'ok',
    latest: {
      definitionId: v2 ? 'handlarborsen-production-v2' : 'handlarborsen-legacy-v1',
      dataScope: v2 ? 'production_excluding_quarantined_test' : 'legacy_all_organisations',
      snapshotDate: '2026-12-20',
      observedAt: ago(5),
      freshness: 'fresh',
      completeness: 'partial',
      metrics: [
        { key: 'vehicles_published_active', value: 8 },
        { key: 'companies_registered_total', value: null },
        { key: 'bids_last_24h', value: 0 },
        { key: 'private-test', value: 12345 },
      ],
    },
    history: {
      comparison: {
        available: true,
        previousDate: '2026-12-19',
        deltas: { vehicles_published_active: -1, bids_last_24h: 4, 'private-test': 12345 },
      },
    },
  }
}

test('marketplace requires both fixed identifiers and suppresses legacy test-inclusive counts', async () => {
  const f = fixture({}, report(false))
  await f.read([
    { ...hb, id: b.id },
    { ...hb, slug: b.slug },
  ])
  assert.equal(f.markets.length, 0)
  const facts = await f.read([hb, a])
  assert.deepEqual(f.markets, [{ project: hb, scope: { allowedProjectIds: [hb.id, a.id] }, db: f.db }])
  assert.equal(facts.get(a.id).marketplace, null)
  const legacy = facts.get(hb.id)
  assert.equal(legacy.partial, true)
  assert.equal(legacy.marketplace.scope, 'includes_tests')
  assert.equal(legacy.marketplace.realDealersVerified, false)
  assert.equal(legacy.marketplace.metrics, null)
  assert.equal(legacy.marketplace.change, null)
})

test('verified production scope exposes only whitelisted aggregates and comparable levels', async () => {
  const f = fixture({}, report(true))
  const facts = (await f.read([hb])).get(hb.id)
  assert.equal(facts.partial, true)
  const stats = facts.marketplace
  assert.equal(stats.scope, 'excludes_only_quarantined_tests')
  assert.equal(stats.ageHours, 5)
  assert.equal(stats.realDealersVerified, false)
  assert.equal(stats.metrics.vehicles_published_active, 8)
  assert.equal(stats.metrics.bids_last_24h, 0)
  assert.equal(stats.metrics.companies_registered_total, null)
  assert.deepEqual(stats.change, { previousDate: '2026-12-19', vehicles_published_active: -1 })
  assert.doesNotMatch(JSON.stringify(facts), /private-|12345/)
})

test('old snapshots stay dated and stale, denied marketplace does not fabricate values', async () => {
  const f = fixture({ revenue_snapshots: [snapshot(52, 0, 0)] })
  const results = await f.read([a, hb])
  assert.equal(results.get(a.id).subscriptions.stale, true)
  assert.equal(results.get(a.id).subscriptions.ageHours, 52)
  assert.equal(results.get(a.id).subscriptions.mrrSek, 0)
  assert.equal(results.get(hb.id).marketplace, null)
  assert.equal(results.get(hb.id).partial, true)
})

const site = { ...a, route: 'webb-' + 'a'.repeat(32) }
const plan = {
  project_id: a.id,
  id: 'private-plan',
  current_revision_id: 'private-current',
  updated_at: ago(1),
}
const revision = {
  project_id: a.id,
  id: plan.current_revision_id,
  plan_id: plan.id,
  created_at: ago(1),
  number: 2,
  design_review_required: false,
  purpose: 'Wash cars',
  audience: 'private-email',
  content: 'private-brief',
}
const clean = (s, n) => (s.includes('private-') ? null : s.slice(0, n))

test('only active, filtered workflow names and the single current site revision can leave the reader', async () => {
  const f = fixture({
    workflows: ['private-name', ...Array.from({ length: 10 }, (_, i) => 'Task ' + i)].map((name) => ({
      project_id: a.id,
      active: true,
      name,
    })),
    website_build_plans: [plan, { ...plan, project_id: b.id, current_revision_id: 'other' }],
    website_build_plan_revisions: [revision, { ...revision, id: 'private-older', purpose: 'Older' }],
  })
  const results = await f.read([site, b], signal, clean)
  const facts = results.get(a.id)
  assert.equal(f.calls.length, 12)
  assert.equal(f.calls.find((c) => c.table === 'workflows').columns, 'project_id,name')
  const call = f.calls.find((c) => c.table === 'website_build_plan_revisions')
  assert.deepEqual(call.scope, ['project_id', [a.id]])
  assert.deepEqual(call.ids, [plan.current_revision_id])
  assert.equal(
    call.columns,
    'id,project_id,plan_id,number,created_at,design_review_required,purpose:content->>purpose,audience:content->>audience',
  )
  assert.equal(facts.activeWorkflows, 11)
  assert.deepEqual(
    facts.activeWorkflowNames,
    Array.from({ length: 8 }, (_, i) => 'Task ' + i),
  )
  assert.deepEqual(facts.sitePlan, {
    purpose: 'Wash cars',
    revision: 2,
    designReviewRequired: false,
    asOf: ago(1),
  })
  assert.equal(results.get(b.id).sitePlan, undefined)
  assert.doesNotMatch(JSON.stringify([...results.values()]), /private-|Older/)
})

test('ambiguous plan, wrong project, wrong revision or incomplete revision read never give site details', async () => {
  for (const [plans, rows] of [
    [[plan, plan], [revision]],
    [[plan], [{ ...revision, plan_id: 'wrong' }]],
    [[plan], [{ ...revision, project_id: b.id }]],
    [[plan], [{ ...revision, id: 'old' }]],
    [[plan], () => ({ data: [revision], count: 2 })],
  ]) {
    const f = fixture({ website_build_plans: plans, website_build_plan_revisions: rows })
    const facts = (await f.read([site, b], signal, clean)).get(a.id)
    assert.equal(facts.sitePlan, undefined)
    assert.equal(facts.partial, true)
    assert.equal(facts.websitePlans, plans.length)
    if (plans.length > 1) assert.equal(f.calls.length, 11)
  }
  const f = fixture({ website_build_plans: [plan], website_build_plan_revisions: [revision] })
  assert.equal((await f.read([site])).get(a.id).sitePlan, undefined)
  assert.equal(f.calls.length, 11)
})

test('followers compare the same project, platform and calendar date only', async () => {
  const row = {
    project_id: a.id,
    platform: 'youtube',
    snapshot_date: '2026-12-20',
    captured_at: ago(2),
    followers: 12,
    raw: 'never',
  }
  const f = fixture({
    account_snapshots: [
      row,
      { ...row, platform: 'instagram', followers: 0 },
      { ...row, project_id: b.id, followers: 500 },
      { ...row, snapshot_date: '2026-12-13', captured_at: ago(170), followers: 8 },
      { ...row, snapshot_date: '2026-12-15', captured_at: ago(125), platform: 'instagram', followers: 7 },
    ],
  })
  const facts = (await f.read([a])).get(a.id)
  assert.deepEqual(facts.channels, [
    {
      platform: 'youtube',
      date: '2026-12-20',
      followers: 12,
      stale: false,
      previousDate: '2026-12-13',
      change7d: 4,
    },
    { platform: 'instagram', date: '2026-12-20', followers: 0, stale: false },
  ])
})

test('only confirmed channel deliveries count and projects without a media history have no video estimate', async () => {
  const row = { project_id: a.id, publication_id: 'private-post', created_at: ago(2), to_state: 'published' }
  const f = fixture({
    social_publication_events: [
      row,
      row,
      { ...row, project_id: b.id, publication_id: 'other' },
      { ...row, publication_id: 'pending', to_state: 'uncertain' },
      { ...row, publication_id: 'old', created_at: ago(169) },
    ],
  })
  const fact = (await f.read([a])).get(a.id)
  assert.deepEqual(fact.socialDeliveries, { confirmed7d: 1, lastAt: ago(2) })
  assert.equal(fact.publishedMedia7d, null)
  assert.equal(fact.publishedArticles7d, null)
  assert.doesNotMatch(JSON.stringify(fact), /private-post/)
})
