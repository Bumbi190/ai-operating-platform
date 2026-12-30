import { getProjectBySlug } from '@/lib/project/get-project'
import { createClient } from '@/lib/supabase/server'
import { resolveExecutionStop } from '@/lib/governance/execution-stop'
import { isVimeloProject } from '@/lib/vimelo-sales/hub.mjs'
import { makeFixturePreview, renderFixtureReview } from '@/lib/vimelo-sales/fixture.mjs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Local-development-only review surface. No new project, DB writes, jobs,
 * provider calls, mail or actual leads. Existing RLS project resolver and
 * explicit owner guard mirror the existing project lead-finder.
 *
 * The route is intentionally invisible until a separate VIMELO project exists
 * in an authorized test environment and the local-only flag is enabled.
 */
export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const hidden = () => new Response(null, { status: 404 })
  if (process.env.NODE_ENV !== 'development' || process.env.VERCEL_ENV === 'production' ||
      process.env.VIMELO_SALES_FIXTURE_ENABLED !== 'true' || params.slug !== 'vimelo') return hidden()
  const project = await getProjectBySlug(params.slug)
  if (!project || !isVimeloProject(project)) return hidden()

  const db = await createClient()
  const { data: { user }, error: authError } = await db.auth.getUser()
  if (authError || !user) return hidden()
  const { data: owned, error: ownerError } = await db.from('projects')
    .select('id').eq('id', project.id).eq('owner_id', user.id).maybeSingle()
  if (ownerError || !owned || owned.id !== project.id) return hidden()

  const stop = await resolveExecutionStop(db, { context: 'OPERATOR_EXECUTION', projectId: project.id })
  // Stop authority unavailable is not permission. This preview shows only
  // fictional test data and never uses an existing sales send or write path.
  const result = makeFixturePreview(
    { id: project.id, slug: project.slug, executionPaused: stop.projectPaused ?? project.executionPaused },
    stop.allowed && stop.globalPaused === false ? false : true,
  )
  return new Response(renderFixtureReview(result), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    },
  })
}
