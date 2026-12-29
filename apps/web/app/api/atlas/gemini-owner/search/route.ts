import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'
import {
  runtimeAssistantConfig,
  getVerifiedFreeKey,
} from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { readAtlasRuntimeFreeSubject } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-verification'
import { watchAtlasVoiceSession } from '@/lib/atlas/voice-pilot/stream-authority'
import { isPublicQuery, searchPublicWeb } from '@/lib/atlas/voice-pilot/live-web-search'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
const headers = { 'Cache-Control': 'private, no-store' }
// Local burst protection. The account-level cap remains in Google Cloud.
let nextLookup = 0
export async function POST(req: Request) {
  const fail = (status = 404) => new Response(null, { status, headers })
  const url = new URL(req.url)
  if (
    req.signal.aborted ||
    url.search ||
    req.headers.get('origin') !== url.origin ||
    req.headers.get('content-type') !== 'application/json' ||
    !req.body
  )
    return fail()
  const config = runtimeAssistantConfig(process.env)
  if (!config?.owner || !(await resolveOwnerGeminiPreview(config.owner))) return fail()
  const reader = req.body.getReader()
  let query: unknown
  try {
    let bytes = 0,
      body = ''
    const decoder = new TextDecoder('utf-8', { fatal: true })
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 1024) return fail(400)
      body += decoder.decode(value, { stream: true })
    }
    const input = JSON.parse(body + decoder.decode())
    if (Object.keys(input).length !== 1) return fail(400)
    query = input.query
  } catch {
    return fail(400)
  } finally {
    void reader.cancel().catch(() => {})
  }
  if (!isPublicQuery(query)) return fail(400)
  if (Date.now() < nextLookup) return fail(429)
  nextLookup = Date.now() + 5000
  const access = watchAtlasVoiceSession(
    config.owner,
    AbortSignal.any([req.signal, AbortSignal.timeout(24000)]),
  )
  try {
    await access.ready
    if (access.signal.aborted) return fail()
    const key = await getVerifiedFreeKey(config, readAtlasRuntimeFreeSubject, fetch, access.signal)
    if (!key || access.signal.aborted || !(await resolveOwnerGeminiPreview(config.owner))) return fail()
    const answer = await searchPublicWeb(key, query, access.signal)
    if (!answer || access.signal.aborted) return fail(502)
    if (!(await resolveOwnerGeminiPreview(config.owner)) || access.signal.aborted) return fail()
    return Response.json(answer, { headers })
  } catch {
    return fail(503)
  } finally {
    access.dispose()
  }
}
