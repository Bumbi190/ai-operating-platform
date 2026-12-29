import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { HANDLARBORSEN_PROJECT_ID, HANDLARBORSEN_PROJECT_SLUG } from '../collectors/handlarborsen-marketplace'
import { loadHandlarborsenMarketplaceReport } from '../project-analytics/handlarborsen-marketplace-read'
import type { MarketplaceReport } from '../project-analytics/handlarborsen-marketplace-report'

type Row = Record<string, unknown>
type Batch = Map<string, Row[]>
const HOUR = 3_600_000
const LIMIT = 1000

function timestamp(raw: unknown, now: number) {
  if (typeof raw !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(raw))
    return null
  if (!date(raw.slice(0, 10))) return null
  const time = Date.parse(raw)
  return Number.isFinite(time) && time <= now ? new Date(time).toISOString() : null
}

function date(raw: unknown) {
  return typeof raw === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(raw) &&
    Number.isFinite(Date.parse(raw)) &&
    new Date(raw).toISOString().slice(0, 10) === raw
    ? raw
    : null
}

function count(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
}

function sek(n: unknown) {
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER / 100
    ? n
    : null
}

function delta(a: number | null, b: number | null) {
  return a !== null && b !== null ? Math.round((a - b) * 100) / 100 : null
}

// Stripe collector measures subscriptions created since month start, not a daily gain.
// Only compare levels. Never subtract two month-to-date or rolling-window measurements.
function subscriptions(rows: Row[] | undefined, now: number) {
  function measure(row: Row | undefined) {
    if (!row) return null
    const day = date(row.snapshot_date)
    const capturedAt = timestamp(row.captured_at, now)
    if (!day || !capturedAt || day > new Date(now).toISOString().slice(0, 10)) return null
    return {
      date: day,
      capturedAt,
      ageHours: Math.floor((now - Date.parse(capturedAt)) / HOUR),
      stale: now - Date.parse(capturedAt) > 26 * HOUR,
      active: count(row.active_subscribers),
      newMonthToDate: count(row.new_subscribers),
      trialing: count(row.trialing),
      mrrSek: row.currency === 'sek' ? sek(row.mrr_sek) : null,
      revenueMonthSek: row.currency === 'sek' ? sek(row.revenue_month_sek) : null,
    }
  }
  // SQL orders the whole batch by date descending. Don't skip a corrupt latest row.
  const latest = measure(rows?.[0])
  if (!latest) return null
  const previous = measure(rows?.[1])
  const change =
    previous && previous.date < latest.date && previous.capturedAt < latest.capturedAt
      ? {
          previousDate: previous.date,
          active: delta(latest.active, previous.active),
          trialing: delta(latest.trialing, previous.trialing),
          mrrSek: delta(latest.mrrSek, previous.mrrSek),
        }
      : null
  return { ...latest, change }
}

function marketplace(report: MarketplaceReport, now: number) {
  const snapshot = report.latest
  if (report.state !== 'ok' || !snapshot) return null
  const day = date(snapshot.snapshotDate)
  const observedAt = timestamp(snapshot.observedAt, now)
  if (!day || !observedAt || day > new Date(now).toISOString().slice(0, 10)) return null
  if (!['complete', 'partial', 'unavailable'].includes(snapshot.completeness)) return null
  const details = {
    date: day,
    observedAt,
    ageHours: Math.floor((now - Date.parse(observedAt)) / HOUR),
    stale: snapshot.freshness === 'stale',
    completeness: snapshot.completeness,
    lastAttemptFailed: report.collection ? report.collection.latestAttemptFailed === true : null,
    realDealersVerified: false,
  }
  // The legacy population includes test companies. Even v2 only removes quarantined
  // organisations and must never be used to claim a number of real car dealers.
  if (
    snapshot.definitionId === 'handlarborsen-legacy-v1' &&
    snapshot.dataScope === 'legacy_all_organisations'
  ) {
    return { ...details, scope: 'includes_tests', metrics: null, change: null }
  }
  if (
    snapshot.definitionId !== 'handlarborsen-production-v2' ||
    snapshot.dataScope !== 'production_excluding_quarantined_test'
  )
    return null

  const comparison = report.history.comparison
  const metrics: Record<string, number | null> = {}
  const differences: Record<string, number> = {}
  for (const key of [
    'companies_registered_total',
    'companies_verified_total',
    'vehicles_published_active',
    'vehicles_reserved',
    'vehicles_published_last_24h',
    'bids_total',
    'bids_last_24h',
    'interests_last_24h',
    'offers_last_24h',
    'deals_completed_total',
    'deals_completed_last_24h',
  ] as const) {
    metrics[key] = count(snapshot.metrics.find((m) => m.key === key)?.value)
    if (comparison.available && metrics[key] !== null && !key.endsWith('_last_24h')) {
      const diff = comparison.deltas[key]
      if (typeof diff === 'number' && Number.isSafeInteger(diff)) differences[key] = diff
    }
  }
  const previousDate = comparison.available && date(comparison.previousDate)
  const change =
    previousDate && previousDate < day && Object.keys(differences).length
      ? { previousDate, ...differences }
      : null
  return { ...details, scope: 'excludes_only_quarantined_tests', metrics, change }
}

function dated(rows: Row[] | undefined, field: 'published_at' | 'updated_at', now: number) {
  if (!rows) return null
  let last: string | null = null
  let recent = 0
  for (const row of rows) {
    const at = timestamp(row[field], now)
    if (!at) return null
    if (!last || at > last) last = at
    if (Date.parse(at) >= now - 7 * 24 * HOUR) recent++
  }
  return { last, recent }
}

// A confirmed social publication is a channel delivery, not necessarily a unique
// production. Repeated state notifications must not multiply a delivery.
function socialDeliveries(rows: Row[] | undefined, now: number) {
  if (!rows) return null
  const ids = new Set<string>()
  let last: string | null = null
  for (const row of rows) {
    const at = timestamp(row.created_at, now)
    if (!at || typeof row.publication_id !== 'string' || !row.publication_id) return null
    if (Date.parse(at) < now - 7 * 24 * HOUR) continue
    ids.add(row.publication_id)
    if (!last || at > last) last = at
  }
  return last ? { confirmed7d: ids.size, lastAt: last } : undefined
}

// Report platforms separately. Changes in channel coverage can otherwise look like growth or loss.
function channelLevels(rows: Row[] | undefined, now: number) {
  return ['youtube', 'instagram', 'facebook'].flatMap((platform) => {
    const candidates = rows?.filter((r) => r.platform === platform) ?? []
    const latest = candidates[0]
    if (!latest) return []
    const day = date(latest.snapshot_date)
    const at = timestamp(latest.captured_at, now)
    const followers = count(latest.followers)
    if (
      !day ||
      !at ||
      followers === null ||
      day > new Date(now).toISOString().slice(0, 10) ||
      candidates[1]?.snapshot_date === day
    )
      return []
    const baselineDate = new Date(Date.parse(day) - 7 * 24 * HOUR).toISOString().slice(0, 10)
    const baseline = candidates.filter((r) => r.snapshot_date === baselineDate)
    const previous = baseline.length === 1 ? timestamp(baseline[0].captured_at, now) : null
    const change = previous && previous < at ? delta(followers, count(baseline[0].followers)) : null
    return [
      {
        platform,
        date: day,
        followers,
        stale: now - Date.parse(at) > 26 * HOUR,
        ...(change === null ? {} : { previousDate: baselineDate, change7d: change }),
      },
    ]
  })
}

type Cleaner = (s: unknown, n: number) => string | null

// Apply the owner's full-input filter before accepting even a short excerpt.
function excerpt(value: unknown, limit: number, clean?: Cleaner) {
  if (!clean || typeof value !== 'string') return undefined
  try {
    const text = clean(value, limit)
    return typeof text === 'string' && text.trim() && text.length <= limit ? text : undefined
  } catch {
    return undefined
  }
}

function sitePlan(plan: Row | undefined, rows: Row[] | undefined, now: number, clean?: Cleaner) {
  if (!plan || rows?.length !== 1) return
  const row = rows[0]
  if (row.id !== plan.current_revision_id || row.project_id !== plan.project_id || row.plan_id !== plan.id)
    return
  const revision = count(row.number)
  const asOf = timestamp(row.created_at, now)
  if (!revision || !asOf) return
  const purpose = excerpt(row.purpose, 320, clean)
  const audience = excerpt(row.audience, 180, clean)
  return {
    ...(purpose ? { purpose } : {}),
    ...(audience ? { audience } : {}),
    revision,
    designReviewRequired: typeof row.design_review_required === 'boolean' ? row.design_review_required : null,
    asOf,
  }
}

export type PortfolioFacts = {
  asOf: string
  partial: boolean
  running: number | null
  failed24h: number | null
  pendingApprovals: number | null
  activeWorkflows: number | null
  socialDeliveries?: { confirmed7d: number; lastAt: string }
  channels?: ReturnType<typeof channelLevels>
  activeWorkflowNames?: string[]
  sitePlan?: ReturnType<typeof sitePlan>
  agents: number | null
  publishedMedia7d: number | null
  lastMediaAt: string | null
  publishedArticles7d: number | null
  lastArticleAt: string | null
  websitePlans: number | null
  lastPlanAt: string | null
  subscriptions: ReturnType<typeof subscriptions>
  marketplace: ReturnType<typeof marketplace>
}

// The caller checks owner and lifecycle before AND after this read. IDs stay in
// Map keys only. One batch per source regardless of the number of projects.
export async function portfolioFacts(
  db: ReturnType<typeof createAdminClient>,
  projects: readonly { id: string; slug: string; route?: string }[],
  signal: AbortSignal,
  clean?: Cleaner,
): Promise<Map<string, PortfolioFacts>> {
  const result = new Map<string, PortfolioFacts>()
  if (!projects.length || signal.aborted) return result
  const ids = [...new Set(projects.map((p) => p.id))].slice(0, 64)
  const hb = projects.find(
    (p) => p.id === HANDLARBORSEN_PROJECT_ID && p.slug === HANDLARBORSEN_PROJECT_SLUG && ids.includes(p.id),
  )
  const now = Date.now()
  const asOf = new Date(now).toISOString()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(3500)])
  const expired = new Promise<null>((resolve) =>
    deadline.addEventListener('abort', () => resolve(null), { once: true }),
  )
  function read<T>(work: () => Promise<T>) {
    return Promise.race([
      expired,
      Promise.resolve()
        .then(() => (deadline.aborted ? null : work()))
        .catch(() => null),
    ])
  }

  // Generated types omit some relations. Keep table names and filters local,
  // then validate projected values. Reject truncated batches, including REST limits.
  function batch(
    table: string,
    columns = 'project_id',
    filters: Record<string, string | boolean> = {},
    scope = ids,
    revisionIds?: string[],
  ) {
    return read(async () => {
      let q = (db as any).from(table).select(columns, { count: 'exact' }).in('project_id', scope)
      if (revisionIds) q = q.in('id', revisionIds)
      for (const [key, value] of Object.entries(filters)) q = q.eq(key, value)
      if (table === 'runs' && filters.status === 'failed') {
        q = q.gte('created_at', new Date(now - 24 * HOUR).toISOString()).lte('created_at', asOf)
      }
      if (table === 'social_publication_events') {
        q = q.gte('created_at', new Date(now - 7 * 24 * HOUR).toISOString()).lte('created_at', asOf)
      }
      if (table === 'account_snapshots') {
        q = q
          .gte('snapshot_date', new Date(now - 9 * 24 * HOUR).toISOString().slice(0, 10))
          .order('snapshot_date', { ascending: false })
      }
      if (table === 'revenue_snapshots') q = q.order('snapshot_date', { ascending: false })
      const { data, error, count } = await q.limit(LIMIT).abortSignal(deadline)
      if (error || !Array.isArray(data) || data.length > LIMIT || data.length !== count) return null
      const grouped: Batch = new Map(scope.map((id) => [id, []]))
      for (const row of data) {
        const bucket = grouped.get(row?.project_id)
        if (!bucket) return null
        bucket.push(row)
      }
      return grouped
    })
  }
  // Only generated WebBuilder projects with exactly one plan may contribute a
  // revision. Start this second batch as soon as the plan pointers arrive.
  const sites = new Set(
    projects
      .filter((p) => /^webb-[a-f0-9]{32}$/.test(p.route ?? p.slug) && ids.includes(p.id))
      .map((p) => p.id),
  )
  const planRead = batch(
    'website_build_plans',
    sites.size && clean ? 'project_id,updated_at,id,current_revision_id' : 'project_id,updated_at',
  )
  const current = new Map<string, Row>()
  const revisionRead = planRead.then((plans) => {
    if (!plans || !clean || deadline.aborted) return null
    for (const id of sites) {
      const rows = plans.get(id)
      if (rows?.length !== 1) continue
      const plan = rows[0]
      if (
        typeof plan.id === 'string' &&
        plan.id &&
        typeof plan.current_revision_id === 'string' &&
        /^[a-zA-Z0-9_-]{1,64}$/.test(plan.current_revision_id)
      )
        current.set(id, plan)
    }
    if (!current.size) return null
    return batch(
      'website_build_plan_revisions',
      'id,project_id,plan_id,number,created_at,design_review_required,purpose:content->>purpose,audience:content->>audience',
      {},
      [...current.keys()],
      [...current.values()].map((p) => p.current_revision_id as string),
    )
  })
  const [
    running,
    failed,
    approvals,
    workflows,
    agents,
    plans,
    media,
    articles,
    revenue,
    market,
    revisions,
    accounts,
    deliveries,
  ] = await Promise.all([
    batch('runs', 'project_id', { status: 'running' }),
    batch('runs', 'project_id', { status: 'failed' }),
    batch('approvals', 'project_id', { status: 'pending' }),
    batch('workflows', clean ? 'project_id,name' : 'project_id', { active: true }),
    batch('agents'),
    planRead,
    batch('media_scripts', 'project_id,published_at', { status: 'published' }),
    batch('website_content', 'project_id,published_at', { status: 'published', content_type: 'article' }),
    batch(
      'revenue_snapshots',
      'project_id,snapshot_date,captured_at,active_subscribers,new_subscribers,trialing,mrr_sek,revenue_month_sek,currency',
    ),
    hb
      ? read(async () => {
          const loaded = await loadHandlarborsenMarketplaceReport(
            hb,
            { allowedProjectIds: ids },
            { db, now: new Date(now) },
          )
          return loaded.status === 'ok' ? marketplace(loaded.report, now) : null
        })
      : null,
    revisionRead,
    batch('account_snapshots', 'project_id,snapshot_date,captured_at,platform,followers'),
    batch('social_publication_events', 'project_id,publication_id,created_at', { to_state: 'published' }),
  ])
  if (signal.aborted) return result
  for (const id of ids) {
    const posts = dated(media?.get(id), 'published_at', now)
    const web = dated(articles?.get(id), 'published_at', now)
    const plan = dated(plans?.get(id), 'updated_at', now)
    const details = sitePlan(current.get(id), revisions?.get(id), now, clean)
    const names = workflows
      ?.get(id)
      ?.map((row) => excerpt(row.name, 90, clean))
      .filter((s): s is string => !!s)
      .slice(0, 8)
    const social = socialDeliveries(deliveries?.get(id), now)
    const channels = channelLevels(accounts?.get(id), now)
    const stripe = subscriptions(revenue?.get(id), now)
    const stats = id === hb?.id ? market : null
    const partial =
      ids.length < projects.length ||
      !running ||
      !failed ||
      !approvals ||
      !workflows ||
      !agents ||
      !plan ||
      (!!clean && sites.has(id) && !!plans?.get(id)?.length && !details) ||
      !posts ||
      !web ||
      !revenue ||
      !accounts ||
      social === null ||
      (!!revenue?.get(id)?.length &&
        (!stripe ||
          [
            stripe.active,
            stripe.trialing,
            stripe.newMonthToDate,
            stripe.mrrSek,
            stripe.revenueMonthSek,
          ].includes(null))) ||
      (id === hb?.id &&
        (!stats?.metrics || stats.completeness !== 'complete' || stats.lastAttemptFailed === true))
    result.set(id, {
      asOf,
      partial,
      running: running?.get(id)?.length ?? null,
      failed24h: failed?.get(id)?.length ?? null,
      pendingApprovals: approvals?.get(id)?.length ?? null,
      activeWorkflows: workflows?.get(id)?.length ?? null,
      ...(channels.length ? { channels } : {}),
      ...(names?.length ? { activeWorkflowNames: names } : {}),
      ...(details ? { sitePlan: details } : {}),
      agents: agents?.get(id)?.length ?? null,
      ...(social ? { socialDeliveries: social } : {}),
      publishedMedia7d: posts?.last ? posts.recent : null,
      lastMediaAt: posts?.last ?? null,
      publishedArticles7d: web?.last ? web.recent : null,
      lastArticleAt: web?.last ?? null,
      websitePlans: plans?.get(id)?.length ?? null,
      lastPlanAt: plan?.last ?? null,
      subscriptions: stripe,
      marketplace: stats,
    })
  }
  return result
}
