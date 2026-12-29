import { paidDemoAvailability } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-store'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'

import { canVerifyAtlasRuntimeFreeProvider } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-verification'
import { runtimeFreeConfig, runtimeAssistantConfig, runtimePaidDemoConfig } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { resolveOwnerGeminiGrant } from '@/lib/atlas/voice-pilot/owner-gemini-session.mjs'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' }
  const origin = request.headers.get('origin')
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && new URL(request.url).origin !== origin)) {
    return new Response(null, { status: 404, headers })
  }
  if (!await resolveOwnerGeminiPreview()) return new Response(null, { status: 404, headers })
  const assist=runtimeAssistantConfig(process.env)
  if(assist){
    const grantConfigured=await canVerifyAtlasRuntimeFreeProvider(assist,request.signal)
    return Response.json({mode:'owner-preview',assistant:true,paidDemo:true,voice:'Charon',providerConnected:false,grantConfigured,pageAccess:false},{headers})
  }
  const oneShot=process.env.VERCEL_ENV==='production'
  const paid=runtimePaidDemoConfig(process.env)
  const free=paid?null:runtimeFreeConfig(process.env)
  const runtime=paid??free
  if (paid && !paid.trialId) {
    const availability = await paidDemoAvailability(paid)
    if (availability !== 'available') {
      return Response.json({mode:'owner-preview',paidDemo:true,durationSeconds:45,grantConfigured:false,availability,providerConnected:false,pageAccess:false},{headers})
    }
  }
  const grantConfigured=runtime
    ? await canVerifyAtlasRuntimeFreeProvider(runtime,request.signal)
    : Boolean(resolveOwnerGeminiGrant(process.env,process.env.ATLAS_GEMINI_OWNER_USER_ID))
  return Response.json({ ...(oneShot&&!paid?.trialId?{durationSeconds:paid?45:15}:{}), ...(free?{freeOnly:true}:{}), ...(paid?{paidDemo:true}:{}), ...(paid?.trialId?{singleTrial:true}:{}), mode: 'owner-preview', voice: 'Charon', providerConnected: false, grantConfigured, pageAccess: false }, { headers })
}
