import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { projectLifecycleState } from '@/lib/project/lifecycle/list'
import { getAllowedProjectIds, assertProjectAllowed } from '../isolation'
import { resolveAtlasVoiceAccess } from './access'
import { projects, type Reading } from './project-commands'

export async function projectVoiceOwner(expected?: string) {
  const owner = process.env.ATLAS_GEMINI_RUNTIME_OWNER_USER_ID || process.env.ATLAS_GEMINI_OWNER_USER_ID
  if (!owner || (expected && owner !== expected)) return null
  const operator = await resolveAtlasVoiceAccess({ expectedUserId: owner, strict: true })
  if (operator instanceof Response || operator.userId !== owner) return null
  const db = await createClient()
  const { data, error } = await (db as any)
    .from('omnira_organization_memberships')
    .select('role,revoked_at')
    .eq('user_id', owner)
    .maybeSingle()
  return !error && data?.role === 'owner' && data.revoked_at === null ? owner : null
}

// The single reviewed interactive stop probe for owner-only project readings.
// Returns project IDs, never an execution contract or dispatch authority.
export async function readOwnerProjectScope(
  db: ReturnType<typeof createAdminClient>, owner: string, signal: AbortSignal,
): Promise<string[] | null> {
  if (!owner || signal.aborted) return null
  const [authority, decision, ids] = await Promise.all([
    projectVoiceOwner(owner),
    resolveExecutionStop(db, { context: 'OPERATOR_INTERACTIVE' }),
    getAllowedProjectIds(db, owner),
  ])
  return authority === owner && decision.allowed && decision.resolution === 'RESOLVED' && !signal.aborted
    ? ids : null
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

// No customer rows, approval text, error messages, prompts, arbitrary fields or UUIDs leave this boundary.
export async function readProject(owner: string, slug: string, signal: AbortSignal): Promise<Reading | null> {
  if (signal.aborted || !owner || !projects.some((p) => p.slug === slug)) return null
  const db = createAdminClient() as any
  const ids = await readOwnerProjectScope(db, owner, signal)
  if (!ids?.length || signal.aborted) return null
  const owned = async () => {
    const { data, error } = await db
      .from('projects')
      .select('id,project_lifecycle(state)')
      .eq('owner_id', owner)
      .eq('slug', slug)
      .in('id', ids)
      .abortSignal(signal)
      .maybeSingle()
    return !error && assertProjectAllowed(data?.id, ids) && projectLifecycleState(data) === 'active'
      ? (data.id as string)
      : null
  }
  const id = await owned()
  if (!id || signal.aborted) return null
  const now = Date.now()
  async function total(table: 'runs' | 'approvals', status: 'failed' | 'running' | 'pending') {
    let q = db
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('project_id', id)
      .eq('status', status)
    if (status === 'failed') q = q.gte('created_at', new Date(now - 86400000).toISOString())
    const result = await q.abortSignal(signal)
    return result.error ? null : count(result.count)
  }
  const [running, failed24h, pending, snapshot] = await Promise.all([
    total('runs', 'running'),
    total('runs', 'failed'),
    total('approvals', 'pending'),
    db
      .from('revenue_snapshots')
      .select('snapshot_date,active_subscribers,new_subscribers')
      .eq('project_id', id)
      .order('snapshot_date', { ascending: false })
      .limit(1)
      .abortSignal(signal)
      .maybeSingle(),
  ])
  const s = snapshot.error ? null : snapshot.data
  if (signal.aborted || (await owned()) !== id || !(await projectVoiceOwner(owner)) || signal.aborted)
    return null
  return {
    project: slug,
    measuredAt: new Date(now).toISOString(),
    running,
    failed24h,
    pending,
    subscriptions:
      s && typeof s.snapshot_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.snapshot_date)
        ? {
            asOf: s.snapshot_date,
            active: count(s.active_subscribers),
            createdMonthToDate: count(s.new_subscribers),
          }
        : null,
  }
}
