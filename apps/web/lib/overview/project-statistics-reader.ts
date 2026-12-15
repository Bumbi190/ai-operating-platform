import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAllowedProjectIds } from '@/lib/atlas/isolation'
import { readOverviewPages } from './read-pages'
import { stockholmPeriod } from './period'
import type { OverviewPeriod } from './types'
import { summarizeProjectCosts, type CostRecord } from './project-statistics'

type Agent = { id: string; name: string; model: string | null }
type Run = {
  id: string
  steps_snapshot: unknown
  workflows: { steps: unknown } | { steps: unknown }[] | null
}
function namedAgents(run: Run) {
  const workflow = Array.isArray(run.workflows)
    ? run.workflows[0]
    : run.workflows
  const steps = run.steps_snapshot ?? workflow?.steps
  if (!Array.isArray(steps)) return []
  return steps.flatMap((step) =>
    typeof step?.agent_id === 'string' ? [step.agent_id] : [],
  )
}

export async function readProjectStatistics(
  slug: string,
  period: OverviewPeriod,
  allowedIds?: readonly string[],
) {
  const session = await createClient()
  const {
    data: { user },
  } = await session.auth.getUser()
  if (!user) return null
  const { data: project } = await session
    .from('projects')
    .select('id,name,slug')
    .eq('slug', slug)
    .maybeSingle()
  if (!project || (allowedIds && !allowedIds.includes(project.id))) return null
  const db = createAdminClient()
  const owned = await getAllowedProjectIds(db, user.id)
  if (!owned.includes(project.id)) return null
  const range = stockholmPeriod(period, new Date())
  const [cost, agents, runs, publicationRows] = await Promise.all([
    readOverviewPages<CostRecord>((from, to) =>
      db
        .from('cost_events')
        .select(
          'id,project_id,created_at,cost_sek,operation,model,agent,provider',
        )
        .eq('project_id', project.id)
        .gte('created_at', range.startIso)
        .lt('created_at', range.endIso)
        .order('id')
        .range(from, to),
    ),
    readOverviewPages<Agent>((from, to) =>
      session
        .from('agents')
        .select('id,name,model')
        .eq('project_id', project.id)
        .order('id')
        .range(from, to),
    ),
    readOverviewPages<Run>((from, to) =>
      session
        .from('runs')
        .select('id,steps_snapshot,workflows(steps)')
        .eq('project_id', project.id)
        .eq('status', 'running')
        .order('id')
        .range(from, to),
    ),
    project.slug === 'ai-media-automation'
      ? db.from('media_scripts')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', project.id)
          .eq('status', 'published')
          .gte('published_at', range.startIso)
          .lt('published_at', range.endIso)
          .or('instagram_url.not.is.null,youtube_url.not.is.null,facebook_url.not.is.null')
      : null,
  ])
  const activeAgentIds = new Set(runs.rows.flatMap(namedAgents))
  return {
    name: project.name,
    slug: project.slug,
    period,
    ...(publicationRows ? { recordedPublishedMedia: publicationRows.error ? null : publicationRows.count } : {}),
    dates: range.dayKeys,
    costs: summarizeProjectCosts(cost, project.id, range.dayKeys),
    running: runs.state === 'complete' ? runs.rows.length : null,
    agents:
      agents.state === 'complete'
        ? agents.rows.map((agent) => ({
            id: agent.id,
            name: agent.name,
            model: agent.model,
            inRunningWorkflow:
              runs.state === 'complete' ? activeAgentIds.has(agent.id) : null,
          }))
        : null,
  }
}
export type ProjectStatistics = NonNullable<
  Awaited<ReturnType<typeof readProjectStatistics>>
>
