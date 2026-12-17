import { projectVoiceOwner, readProject } from '@/lib/atlas/voice-pilot/owner-projects'
import { projects } from '@/lib/atlas/voice-pilot/project-commands'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
  const unavailable = () => new Response(null, { status: 404, headers })
  const url = new URL(request.url)
  const slug = url.searchParams.get('project')
  if (
    request.headers.get('sec-fetch-site') !== 'same-origin' ||
    request.headers.get('x-atlas-read') !== 'project' ||
    !slug ||
    !projects.some((p) => p.slug === slug) ||
    [...url.searchParams].length !== 1
  )
    return unavailable()
  try {
    const owner = await projectVoiceOwner()
    if (!owner) return unavailable()
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(7500)])
    const data = await readProject(owner, slug, signal)
    return data && !signal.aborted ? Response.json(data, { headers }) : unavailable()
  } catch {
    return unavailable()
  }
}
