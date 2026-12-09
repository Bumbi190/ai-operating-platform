import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
  const origin = request.headers.get('origin')
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && new URL(request.url).origin !== origin)) {
    return new Response(null, { status: 404, headers })
  }
  if (!await resolveOwnerGeminiPreview()) return new Response(null, { status: 404, headers })
  return Response.json({ mode: 'owner-preview', voice: 'Charon', providerConnected: false, pageAccess: false }, { headers })
}
