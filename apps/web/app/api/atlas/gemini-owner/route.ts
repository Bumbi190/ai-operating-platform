import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'

import { canVerifyAtlasRuntimeFreeProvider } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-verification'
import { runtimeFreeConfig } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { resolveOwnerGeminiGrant } from '@/lib/atlas/voice-pilot/owner-gemini-session.mjs'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
  const origin = request.headers.get('origin')
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && new URL(request.url).origin !== origin)) {
    return new Response(null, { status: 404, headers })
  }
  if (!await resolveOwnerGeminiPreview()) return new Response(null, { status: 404, headers })
  const oneShot=process.env.VERCEL_ENV==='production'
  const free=runtimeFreeConfig(process.env)
  const grantConfigured=free
    ? await canVerifyAtlasRuntimeFreeProvider(free,request.signal)
    : Boolean(resolveOwnerGeminiGrant(process.env,process.env.ATLAS_GEMINI_OWNER_USER_ID))
  return Response.json({ ...(oneShot?{durationSeconds:15}:{}), ...(free?{freeOnly:true}:{}), mode: 'owner-preview', voice: 'Charon', providerConnected: false, grantConfigured, pageAccess: false }, { headers })
}
