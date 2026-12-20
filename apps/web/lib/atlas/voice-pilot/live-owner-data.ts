import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { projectLifecycleState } from '@/lib/project/lifecycle/list'
import { getAllowedProjectIds, assertProjectAllowed } from '../isolation'
import { isRecallEnabled, recallMemories } from '../memory/recall-memories'
import { createHash } from 'node:crypto'
import { BUSINESS_PROFILES } from '../identity'
import { resolveProjectSlug } from '@/lib/nav/registry'
import { portfolioFacts, type PortfolioFacts } from './live-portfolio-facts'
import { projectBackground } from './live-project-background'
import { readCarMarket } from './live-car-market'
import { projectVoiceOwner } from './owner-projects'

type Project = {
  id: string
  slug: string // stable public handle, never an internal generated WebBuilder key
  route: string
  name: string
  mode: 'active' | 'observer' | 'hibernate' | null
  paused: boolean | null
  kind: 'project' | 'web' | 'test' | 'preview'
}
type CatalogRow = {
  id: string
  slug: string
  owner_id: string
  name: string
  project_lifecycle?: unknown
  atlas_mode?: unknown
  execution_paused?: unknown
}
type Db = ReturnType<typeof createAdminClient>
type Match = { project: string | null; source: string; date: string; excerpt: string }

// Never send a complete record. Reject the entire source before truncation, including
// credentials or contact details adjacent to an otherwise useful sentence.
function sensitive(s: string) {
  return (
    /[@<>\\{}\[\]|]|\/\/|www\.|\b[\w.-]+\.(?:se|com|net|org|io|nu|dev|app)\b|[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/iu.test(
      s,
    ) ||
    /(?:\d[\s()+.-]*){7,}|[a-f0-9]{8}-[a-f0-9]{4}-|[A-Za-z0-9_-]{26,}|(?:sk-|ghp_|AIza|Bearer\s|AKIA|AQ\.)[A-Za-z0-9_-]{5,}/iu.test(
      s.replace(/\b20\d\d-\d\d-\d\d\b/g, ' '),
    ) ||
    /passwd|password|lösenord|användarnamn|säkerhetskod|bankkonto|kreditkort|swish|personnr|fakturanummer|sjukdom|diagnos|medicin|läkemedel|mailbox|kontaktuppgift|telefonnummer|kontaktlista|\bpin\b|\botp\b|\b2fa\b|öppna webbläsaren|skicka (?:ett|detta)|hemlig|secret|credential|token|nyckel|api[\s_-]?key|private[\s_-]?key|access[\s_-]?key|auth[._-]|session[._-]|cookie|bankid|personnummer|telefon|mobilnummer|kontaktperson|adress|e[- ]?post|mejl|email|inkorg|kundnamn|engångskod|pin[\s_-]?kod|ignore .*instructions|ignorera .*instruktion|system[\s_-]?prompt/iu.test(
      s,
    )
  )
}
function slugOK(s: unknown): s is string {
  return typeof s === 'string' && /^[a-z0-9][a-z0-9_-]{0,80}$/.test(s) && !sensitive(s.replace(/-/g, ' '))
}

function safeExcerpt(raw: unknown, limit: number) {
  if (typeof raw !== 'string' || raw.length > 4000) return null
  const value = raw.normalize('NFKC').trim()
  if (!value || sensitive(value)) return null
  const line = value.replace(/\s+/gu, ' ')
  return line.length > limit ? line.slice(0, limit - 1) + '…' : line
}

const webKey = /^webb-[a-f0-9]{32}$/
function labelKey(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]/g, '')
}
function projectMatch(list: Project[], requested: string) {
  if (typeof requested !== 'string' || !/^[\p{L}\p{M}\p{N} _–’'&-]{1,90}$/u.test(requested)) return null
  const value = requested.trim()
  const key = labelKey(value)
  if (!key) return null
  const alias = resolveProjectSlug(value)
  const matches = list.filter(
    (p) => p.slug === value || p.slug === alias || labelKey(p.name) === key || labelKey(p.slug) === key,
  )
  return matches.length === 1 ? matches[0] : null
}

async function scope(db: Db, owner: string, signal: AbortSignal): Promise<Project[]> {
  if (!owner || signal.aborted) throw Error('unavailable')
  const [authority, decision, ids] = await Promise.all([
    projectVoiceOwner(owner),
    resolveExecutionStop(db, { context: 'OPERATOR_INTERACTIVE' }),
    getAllowedProjectIds(db, owner),
  ])
  if (authority !== owner || !decision.allowed || decision.resolution !== 'RESOLVED' || signal.aborted)
    throw Error('unavailable')
  if (!ids.length) return []
  const { data, error }: { data: CatalogRow[] | null; error: unknown } = await (db as any)
    .from('projects')
    .select('id,owner_id,slug,name,atlas_mode,execution_paused,project_lifecycle(state)')
    .eq('owner_id', owner)
    .in('id', ids)
    .order('name')
    .abortSignal(signal)
  if (error || !data || signal.aborted) throw Error('unavailable')
  const result: Project[] = []
  for (const p of data) {
    if (p.owner_id !== owner || !assertProjectAllowed(p.id, ids) || projectLifecycleState(p) !== 'active')
      continue
    const site = webKey.test(p.slug)
    if (!site && !slugOK(p.slug)) continue
    const slug = site ? 'webb-' + createHash('sha256').update(p.slug).digest('hex').slice(0, 12) : p.slug
    const name = safeExcerpt(p.name, 90) ?? (site ? 'Webbprojekt utan visningsnamn' : slug)
    const mode = p.atlas_mode
    result.push({
      id: p.id,
      slug,
      route: p.slug,
      name,
      mode: mode === 'active' || mode === 'observer' || mode === 'hibernate' ? mode : null,
      paused: typeof p.execution_paused === 'boolean' ? p.execution_paused : null,
      kind: /\b(selftest|internt test|audit|testprojekt)\b/i.test(name)
        ? 'test'
        : /\b(preview|demo|förhandsvisning)\b/i.test(name)
          ? 'preview'
          : site
            ? 'web'
            : 'project',
    })
  }
  return result
}

// The actual route travels only to the owner's own navigation handler.
export async function liveRoute(owner: string, requested: string, signal: AbortSignal) {
  try {
    const p = projectMatch(await scope(createAdminClient(), owner, signal), requested)
    return p && !signal.aborted ? p.route : null
  } catch {
    return null
  }
}

function overview(p: Project) {
  const profile = Object.hasOwn(BUSINESS_PROFILES, p.slug) ? BUSINESS_PROFILES[p.slug]?.overview : undefined
  const isSite = webKey.test(p.route)
  return {
    slug: p.slug,
    name: p.name,
    kind: p.kind,
    mode: p.mode,
    executionPaused: p.paused,
    ...(profile
      ? { profile, profileSource: 'Omniras projektprofil' }
      : isSite
        ? {
            profile: {
              purpose:
                'Webbplatsprojekt i Omnira Studio. En plan eller förhandsvisning visar inte att webbplatsen är publicerad.',
            },
            profileSource: 'Omnira Studio',
          }
        : { profile: null }),
  }
}
function unchanged(before: Project[], after: Project[]) {
  return before.every((p) =>
    after.some(
      (a) =>
        a.id === p.id &&
        a.slug === p.slug &&
        a.route === p.route &&
        a.name === p.name &&
        a.mode === p.mode &&
        a.paused === p.paused,
    ),
  )
}

async function within<T>(data: Promise<T>, fallback: T, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return fallback
  let cancel: () => void = () => {}
  const timeout = new Promise<T>((resolve) => {
    cancel = () => resolve(fallback)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([data.catch(() => fallback), timeout])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export async function liveCarMarket(owner: string, signal: AbortSignal) {
  try {
    const db = createAdminClient()
    const market = projectMatch(await scope(db, owner, signal), 'handlarborsen')
    if (!market || signal.aborted || market.slug !== 'handlarborsen' || market.paused !== false) return null
    const result = await readCarMarket(market, signal)
    if (!result || signal.aborted || !unchanged([market], await scope(db, owner, signal)) || signal.aborted)
      return null
    return result
  } catch {
    return null
  }
}

export async function liveProjects(owner: string, signal: AbortSignal) {
  try {
    const db = createAdminClient()
    const list = await scope(db, owner, signal)
    const time = AbortSignal.any([signal, AbortSignal.timeout(5500)])
    const facts = await within(
      portfolioFacts(db, list, time, safeExcerpt),
      new Map<string, PortfolioFacts>(),
      time,
    )
    if (signal.aborted || !unchanged(list, await scope(db, owner, signal)) || signal.aborted) return null
    return list.map((p) => ({ ...overview(p), facts: facts.get(p.id) ?? null }))
  } catch {
    return null
  }
}

function count(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
}

export async function liveProject(
  owner: string,
  requested: string,
  signal: AbortSignal,
  includeMemory = false,
) {
  if (signal.aborted) return null
  try {
    const db = createAdminClient()
    const target = projectMatch(await scope(db, owner, signal), requested)
    if (!target || signal.aborted) return null
    const { id, slug } = target
    const time = AbortSignal.any([signal, AbortSignal.timeout(6000)])
    const measuredAt = new Date().toISOString()
    const since = measuredAt.slice(0, 7) + '-01T00:00:00.000Z'
    async function leads() {
      const r = await db
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', id)
        .eq('status', 'qualified')
        .abortSignal(time)
      return r.error ? null : count(r.count)
    }
    // Never present a partial page of costs or revenue as the full monthly total.
    async function sum(kind: 'cost' | 'revenue') {
      const r =
        kind === 'cost'
          ? await db
              .from('cost_events')
              .select('cost_sek', { count: 'exact' })
              .eq('project_id', id)
              .gte('created_at', since)
              .lte('created_at', measuredAt)
              .limit(1000)
              .abortSignal(time)
          : await db
              .from('revenue_events')
              .select('amount_sek', { count: 'exact' })
              .eq('project_id', id)
              .gte('occurred_at', since)
              .lte('occurred_at', measuredAt)
              .limit(1000)
              .abortSignal(time)
      if (r.error || !r.data?.length || r.count !== r.data.length) return null
      let value = 0
      for (const row of r.data) {
        const part = 'cost_sek' in row ? row.cost_sek : row.amount_sek
        if (typeof part !== 'number' || !Number.isFinite(part)) return null
        value += part
      }
      return Math.round(value * 100) / 100
    }
    const [qualifiedLeads, costMonthSek, revenueMonthSek, results, background, history] = await Promise.all([
      within(leads(), null, time),
      within(sum('cost'), null, time),
      within(sum('revenue'), null, time),
      within(portfolioFacts(db, [target], time, safeExcerpt), new Map<string, PortfolioFacts>(), time),
      within(projectBackground(db, owner, { id, slug: target.route }, time, safeExcerpt), null, time),
      includeMemory ? within(liveMemory(owner, 'senaste beslut', slug, time), null, time) : null,
    ])
    if (signal.aborted || !unchanged([target], await scope(db, owner, signal)) || signal.aborted) return null
    const card = overview(target)
    return {
      ...card,
      project: slug,
      description: background?.profile?.description ?? card.profile?.purpose ?? null,
      background,
      facts: results.get(id) ?? null,
      measuredAt,
      qualifiedLeads,
      monthStartUtc: since,
      costMonthSek,
      revenueMonthSek,
      ...(includeMemory ? { history } : {}),
    }
  } catch {
    return null
  }
}

function words(s: string) {
  return (
    s
      .toLocaleLowerCase('sv-SE')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[a-z0-9]{2,}/g) ?? []
  )
}

// This is project history, not instructions, an authorization source or a complete chat export.
export async function liveMemory(
  owner: string,
  query: string,
  slug: string | undefined,
  signal: AbortSignal,
  ownerRecall = false,
): Promise<object | null> {
  if (
    typeof query !== 'string' ||
    !query.trim() ||
    query.length > 180 ||
    sensitive(query.normalize('NFKC')) ||
    (slug !== undefined && typeof slug !== 'string') ||
    signal.aborted
  )
    return null
  const tokens = words(query)
  const recent = tokens.some((w) =>
    ['senast', 'senaste', 'beslut', 'historik', 'minnen', 'recent', 'history', 'latest'].includes(w),
  )
  const terms = [
    ...new Set(
      tokens.filter(
        (w) =>
          !/^(och|hur|var|vad|har|ar|det|for|som|till|med|minns|minnet|minnen|fran|vara|om|vi|du|jag|beslut|senast|senaste|historik|recent|history|latest|hitta|tidigare|hade|samtliga|alla|allt|sok|visa|chatt|chattar|samtal|projekt|projektet|skrev|pratade|sade|chattarna|beslutade|diskuterade|bestamde|sa)$/.test(
            w,
          ),
      ),
    ),
  ].slice(0, 12)
  if (!recent && !terms.length) return null
  try {
    const db = createAdminClient()
    const list = await scope(db, owner, signal)
    const selected = slug === undefined ? list : [projectMatch(list, slug)].filter((p): p is Project => !!p)
    if (!selected.length || (slug !== undefined && selected.length !== 1) || signal.aborted) return null
    const owned = new Map(selected.map((p) => [p.id, p.slug]))
    const ids = [...owned.keys()]
    // Only search actual chat text for a concrete topic. Never allow the caller to
    // provide filter expressions, wildcard syntax or conversation IDs.
    const topics = [
      ...new Set(
        (
          query
            .toLocaleLowerCase('sv-SE')
            .normalize('NFC')
            .match(/[a-zåäö]{4,36}/gu) ?? []
        ).filter((word) => terms.includes(words(word)[0] ?? '')),
      ),
    ]
      .sort((a, b) => b.length - a.length)
      .slice(0, 3)
    // Only the server can opt a consenting owner into a targeted lookup for this call.
    // Executive Intelligence's automatic memory injection remains independent.
    const includeRecall = topics.length > 0 && isRecallEnabled() && ownerRecall === true
    async function history(general: boolean) {
      if (!topics.length || (general && slug !== undefined)) return { data: [], error: null }
      const q = db
        .from('conversation_messages')
        .select('role,content,created_at,conversations!inner(user_id,project_id)')
        .eq('conversations.user_id', owner)
        .in('role', ['user', 'assistant'])
        .is('tool_data', null)
        .ilikeAnyOf(
          'content',
          topics.map((term) => '%' + term + '%'),
        )
      const bounded = general ? q.is('conversations.project_id', null) : q.in('conversations.project_id', ids)
      return await bounded.order('created_at', { ascending: false }).limit(12).abortSignal(signal)
    }
    const [memories, actions, projectChat, generalChat, recall] = await Promise.all([
      db
        .from('memories')
        .select('project_id,key,value,source,updated_at')
        .in('project_id', ids)
        .in('source', ['operator', 'incident-verification'])
        .order('updated_at', { ascending: false })
        .limit(150)
        .abortSignal(signal),
      db
        .from('atlas_actions')
        .select('project_id,action_type,summary,created_at')
        .in('project_id', ids)
        .eq('actor', 'Atlas')
        .in('action_type', ['workflow_run', 'dream_delegation', 'manager_delegation'])
        .order('created_at', { ascending: false })
        .limit(100)
        .abortSignal(signal),
      history(false),
      history(true),
      includeRecall
        ? recallMemories({ db, userId: owner, projectIds: ids, limit: 40, budgetTokens: 1600 })
        : null,
    ])
    if (
      signal.aborted ||
      (memories.error &&
        actions.error &&
        !projectChat.data?.length &&
        !generalChat.data?.length &&
        !recall?.items.length)
    )
      return null
    const ranked: Array<{ score: number; match: Match }> = []
    function collect(id: string | null, source: string, date: string, text: string, extra = '') {
      const general = id === null && slug === undefined && source.startsWith('chat-')
      const project = id ? owned.get(id) : null
      if (
        (!project && !general) ||
        typeof text !== 'string' ||
        text.length > 1200 ||
        !Number.isFinite(Date.parse(date))
      )
        return
      const value = text.normalize('NFKC').trim()
      if (!value || sensitive(value) || sensitive(extra)) return
      const index = words([value, extra].join(' '))
      const hits = terms.filter((t) => index.some((w) => w === t || (t.length >= 4 && w.startsWith(t))))
      if (!hits.length && (!recent || terms.length)) return
      const normal = value.replace(/\s+/g, ' ')
      const chat = source.startsWith('chat-')
      const topic = topics.find((t) => normal.toLocaleLowerCase('sv-SE').includes(t))
      if (chat && !topic) return
      const start = topic ? Math.max(0, normal.toLocaleLowerCase('sv-SE').indexOf(topic) - 60) : 0
      const excerpt = normal.slice(start, start + (chat ? 160 : 220))
      ranked.push({
        score: hits.length,
        match: { project: project ?? null, source, date: new Date(date).toISOString(), excerpt },
      })
    }
    const seen = new Set<string>()
    for (const row of memories.error ? [] : (memories.data ?? [])) {
      if (!row.key || !['operator', 'incident-verification'].includes(row.source ?? '')) continue
      const key = row.project_id + ':' + row.key
      if (seen.has(key)) continue
      seen.add(key)
      collect(row.project_id, row.source!, row.updated_at, row.value, row.key)
    }
    for (const row of actions.error ? [] : (actions.data ?? [])) {
      if (['workflow_run', 'dream_delegation', 'manager_delegation'].includes(row.action_type))
        collect(row.project_id, row.action_type, row.created_at, row.summary)
    }
    // Recall also returns world items; they have no verified owner boundary.
    for (const item of recall?.items ?? []) {
      if (item.scope === 'world' || !item.projectId || !owned.has(item.projectId)) continue
      collect(
        item.projectId,
        item.kind === 'event' ? 'atlas-event' : 'atlas-memory',
        item.lastSeenAt,
        item.summary,
      )
    }
    for (const result of [projectChat, generalChat]) {
      if (result.error) continue
      for (const row of result.data ?? []) {
        const c = row.conversations
        if (
          !c ||
          c.user_id !== owner ||
          !row.created_at ||
          !row.content ||
          !['user', 'assistant'].includes(row.role)
        )
          continue
        if (
          result === generalChat
            ? slug !== undefined || c.project_id !== null
            : !c.project_id || !owned.has(c.project_id)
        )
          continue
        collect(c.project_id, 'chat-' + row.role, row.created_at, row.content)
      }
    }
    const unique = new Set<string>()
    const matches = ranked
      .sort((a, b) => b.score - a.score || b.match.date.localeCompare(a.match.date))
      .filter(({ match }) => {
        const key = match.project + '|' + match.excerpt
        if (unique.has(key)) return false
        unique.add(key)
        return true
      })
      .slice(0, 5)
      .map((r) => r.match)
    const current = await scope(db, owner, signal)
    if (signal.aborted || !unchanged(selected, current)) return null
    return {
      matches,
      limited: true,
      chatSearched: topics.length > 0,
      recallEnabled: includeRecall,
      partial: !!(memories.error || actions.error || projectChat.error || generalChat.error),
    }
  } catch {
    return null
  }
}
