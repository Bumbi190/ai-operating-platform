import { projectVoiceOwner } from '@/lib/atlas/voice-pilot/owner-projects'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { getAllowedProjectIds } from '@/lib/atlas/isolation'
import { HANDLARBORSEN_PROJECT_ID as project } from '@/lib/atlas/collectors/handlarborsen-marketplace'
import { projectLifecycleState } from '@/lib/project/lifecycle/list'
import {
  handleHbStratoInboxTool,
  hbStratoInboxReadEnabled,
  HB_STRATO_INBOX_TOOL_NAMES,
} from '@/lib/handlarborsen/distribution/atlas-strato-inbox'

export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
const deny = () => new Response(null, { status: 404, headers })
type Page = {
  status: string
  lastSyncedAt: string | null
  messages: { id: string; from: string; subject: string }[]
}
type Detail = { status: string; bodyAvailable: boolean; body: string | null }

export async function POST(request: Request) {
  const scope = request.headers.get('x-atlas-read')
  const id = request.headers.get('x-atlas-message')
  if (
    request.headers.get('origin') !== 'https://app.omniraos.se' ||
    request.headers.get('sec-fetch-site') !== 'same-origin' ||
    new URL(request.url).search ||
    Number(request.headers.get('content-length')) !== 0 ||
    request.headers.has('transfer-encoding') ||
    !(scope === 'operator' || scope === 'strato') ||
    (id !== null && (scope !== 'strato' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))
  )
    return deny()
  try {
    if (request.body && !(await request.body.getReader().read()).done) return deny()
    const owner = await projectVoiceOwner()
    if (!owner) return deny()
    const db = createAdminClient()
    const live = async () => {
      const stop = await resolveExecutionStop(db, { context: 'OPERATOR_INTERACTIVE' })
      return !request.signal.aborted && stop.allowed && stop.resolution === 'RESOLVED'
    }
    if (!(await live())) return deny()
    if (scope === 'operator')
      return Response.json({ ok: true, strato: hbStratoInboxReadEnabled() }, { headers })
    if (!hbStratoInboxReadEnabled()) return deny()
    const ids = await getAllowedProjectIds(db, owner)
    if (!ids.includes(project)) return deny()
    // Explicit projection for the ungenerated project lifecycle relation.
    type ScopeQuery = {
      select: (columns: string) => ScopeQuery
      eq: (column: string, value: string) => ScopeQuery
      maybeSingle: () => Promise<{ data: { id: string; project_lifecycle: unknown } | null; error: unknown }>
    }
    const projects = db as unknown as { from: (table: 'projects') => ScopeQuery }
    const owned = async () => {
      const { data, error } = await projects
        .from('projects')
        .select('id,project_lifecycle(state)')
        .eq('owner_id', owner)
        .eq('id', project)
        .maybeSingle()
      return !error && data?.id === project && projectLifecycleState(data) === 'active'
    }
    if (!(await owned())) return deny()
    // Resolve an actual owner-owned project conversation. Never accept a client project, mailbox or conversation.
    const { data, error } = await db
      .from('conversations')
      .select('id')
      .eq('user_id', owner)
      .eq('project_id', project)
      .order('id')
      .limit(1)
      .maybeSingle()
    if (error || !data?.id) return deny()
    const read = (index: 0 | 1, input: Record<string, unknown>) =>
      handleHbStratoInboxTool(
        HB_STRATO_INBOX_TOOL_NAMES[index],
        input,
        { userId: owner, allowedProjectIds: [project] },
        data.id,
        db,
      )
    const page = (await read(0, {})) as Page
    if (page.status !== 'ok') return deny()
    const messages = page.messages.slice(0, 3).map(({ id, from, subject }) => ({ id, from, subject }))
    let result: unknown = { messages, lastSyncedAt: page.lastSyncedAt }
    if (id) {
      if (!messages.some((m) => m.id === id)) return deny()
      const detail = (await read(1, { messageId: id })) as Detail
      if (detail.status !== 'ok') return deny()
      result = { body: detail.bodyAvailable ? detail.body : null }
    }
    if (!(await owned()) || !(await projectVoiceOwner(owner)) || !(await live())) return deny()
    return Response.json(result, { headers })
  } catch {
    return deny()
  }
}
