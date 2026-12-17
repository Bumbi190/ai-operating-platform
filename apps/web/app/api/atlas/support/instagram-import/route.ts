import { assertSameOrigin } from '@/lib/atlas/executive/http'
import { manualInstagramReviewRow } from '@/lib/atlas/instagram-manual-import'
import { readBoundedRequestBody } from '@/lib/local-text/identity'
import { isManualInstagramProject, THE_PROMPT_COMMENT_PROJECT as PROJECT } from '@/lib/media/manual-instagram-comments'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const reply = (code: number, status: string) =>
  Response.json({ status }, { status: code, headers: { 'Cache-Control': 'private, no-store' } })

export async function POST(request: Request) {
  if (assertSameOrigin(request)) return reply(403, 'not_allowed')
  if (!isManualInstagramProject(PROJECT)) return reply(404, 'not_available')
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return reply(400, 'invalid_input')
  }

  let body: unknown
  try {
    const bytes = await readBoundedRequestBody(request, 8_192)
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return reply(400, 'invalid_input')
  }
  const item = manualInstagramReviewRow(body)
  if (!item) return reply(400, 'invalid_input')

  try {
    const session = await createClient()
    const { data: { user }, error: authError } = await session.auth.getUser()
    if (authError || !user) return reply(401, 'not_signed_in')

    // The operator cannot select a destination or supply a send action.
    // Check ownership under the caller's session before the service-role write.
    const { data: project, error: ownerError } = await session.from('projects')
      .select('id').eq('id', PROJECT).eq('owner_id', user.id).maybeSingle()
    if (ownerError) return reply(503, 'unavailable')
    if (project?.id !== PROJECT) return reply(404, 'not_available')

    const { data, error } = await createAdminClient().from('comment_replies')
      .upsert(item, { onConflict: 'comment_id', ignoreDuplicates: true }).select('id')
    if (error || !data) return reply(503, 'unavailable')
    return data.length ? reply(201, 'imported') : reply(200, 'already_imported')
  } catch {
    return reply(503, 'unavailable')
  }
}
