import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { projectLifecycleState } from '@/lib/project/lifecycle/list'
import { getAllowedProjectIds, assertProjectAllowed } from '../isolation'
import { isRecallEnabled, recallMemories } from '../memory/recall-memories'
import { OMNIRA_DEMO_PROJECTS } from '../demo/project-tour.mjs'
import { projectVoiceOwner } from './owner-projects'

type Project = { id: string; slug: string; name: string }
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

async function scope(db: Db, owner: string, signal: AbortSignal): Promise<Project[]> {
  if (!owner || signal.aborted) return []
  const [authority, decision, ids] = await Promise.all([
    projectVoiceOwner(owner),
    resolveExecutionStop(db, { context: 'OPERATOR_INTERACTIVE' }),
    getAllowedProjectIds(db, owner),
  ])
  if (
    authority !== owner ||
    !decision.allowed ||
    decision.resolution !== 'RESOLVED' ||
    !ids.length ||
    signal.aborted
  )
    return []
  // The generated Database type predates the project_lifecycle relation.
  const {
    data,
    error,
  }: { data: (Project & { owner_id: string; project_lifecycle?: unknown })[] | null; error: unknown } =
    await (db as any)
      .from('projects')
      .select('id,owner_id,slug,name,project_lifecycle(state)')
      .eq('owner_id', owner)
      .in('id', ids)
      .order('name')
      .abortSignal(signal)
  if (error || !data || signal.aborted) return []
  const result: Project[] = []
  for (const p of data) {
    if (
      p.owner_id !== owner ||
      !assertProjectAllowed(p.id, ids) ||
      projectLifecycleState(p) !== 'active' ||
      !slugOK(p.slug)
    )
      continue
    const name = typeof p.name === 'string' ? p.name.normalize('NFKC').trim() : ''
    result.push({
      id: p.id,
      slug: p.slug,
      name: !name || name.length > 90 || sensitive(name) ? p.slug : name,
    })
  }
  return result
}

export async function liveProjects(
  owner: string,
  signal: AbortSignal,
): Promise<Array<{ name: string; slug: string }>> {
  try {
    const list = await scope(createAdminClient(), owner, signal)
    return list.map(({ slug, name }) => ({ slug, name }))
  } catch {
    return []
  }
}

function count(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
}

export async function liveProject(owner: string, slug: string, signal: AbortSignal): Promise<object | null> {
  if (!slugOK(slug) || signal.aborted) return null
  try {
    const db = createAdminClient()
    const targets = (await scope(db, owner, signal)).filter((p) => p.slug === slug)
    if (targets.length !== 1 || signal.aborted) return null
    const { id, name } = targets[0]
    const now = Date.now(),
      measuredAt = new Date(now).toISOString()
    const since = measuredAt.slice(0, 7) + '-01T00:00:00.000Z'
    async function total(
      table: 'runs' | 'approvals' | 'leads' | 'media_scripts',
      statuses: string[],
      days?: number,
    ) {
      let q = db
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('project_id', id)
        .in('status', statuses)
      if (days)
        q = q.gte(
          table === 'media_scripts' ? 'published_at' : 'created_at',
          new Date(now - days * 86400000).toISOString(),
        )
      const r = await q.abortSignal(signal)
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
              .limit(1000)
              .abortSignal(signal)
          : await db
              .from('revenue_events')
              .select('amount_sek', { count: 'exact' })
              .eq('project_id', id)
              .gte('occurred_at', since)
              .limit(1000)
              .abortSignal(signal)
      if (r.error || !r.data || r.count !== r.data.length) return null
      let value = 0
      for (const row of r.data) {
        const part = 'cost_sek' in row ? row.cost_sek : row.amount_sek
        if (typeof part !== 'number' || !Number.isFinite(part)) return null
        value += part
      }
      return Math.round(value * 100) / 100
    }
    const [
      running,
      failed24h,
      pending,
      qualifiedLeads,
      published7d,
      costMonthSek,
      revenueMonthSek,
      snapshot,
    ] = await Promise.all([
      total('runs', ['running']),
      total('runs', ['failed'], 1),
      total('approvals', ['pending']),
      total('leads', ['qualified']),
      total('media_scripts', ['published'], 7),
      sum('cost'),
      sum('revenue'),
      db
        .from('revenue_snapshots')
        .select('snapshot_date,active_subscribers,new_subscribers,trialing')
        .eq('project_id', id)
        .order('snapshot_date', { ascending: false })
        .limit(1)
        .abortSignal(signal)
        .maybeSingle(),
    ])
    if (
      signal.aborted ||
      !(await scope(db, owner, signal)).some((p) => p.id === id && p.slug === slug) ||
      signal.aborted
    )
      return null
    const s = snapshot.error ? null : snapshot.data
    // The reviewed project descriptions contain no customer settings or credentials.
    const description = OMNIRA_DEMO_PROJECTS.find((p) => p.slug === slug)?.description ?? null
    return {
      project: slug,
      name,
      description,
      measuredAt,
      running,
      failed24h,
      pending,
      qualifiedLeads,
      published7d,
      monthStartUtc: since,
      costMonthSek,
      revenueMonthSek,
      subscriptions:
        s && /^\d{4}-\d\d-\d\d$/.test(s.snapshot_date)
          ? {
              asOf: s.snapshot_date,
              active: count(s.active_subscribers),
              createdMonthToDate: count(s.new_subscribers),
              trialing: count(s.trialing),
            }
          : null,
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
    (slug !== undefined && !slugOK(slug)) ||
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
    const selected = (await scope(db, owner, signal)).filter((p) => slug === undefined || p.slug === slug)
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
    if (signal.aborted || !selected.every((p) => current.some((c) => c.id === p.id && c.slug === p.slug)))
      return null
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
