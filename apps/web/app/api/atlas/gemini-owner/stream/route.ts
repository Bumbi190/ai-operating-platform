import { upgradeWebSocket } from '@vercel/functions'
import { readAtlasRuntimeFreeSubject, reportAtlasRuntimeFreeFailure } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-verification'
import { runtimeFreeConfig, claimVerifiedFreeGrant, getVerifiedFreeKey } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { readAtlasRuntimeFreeGrant, claimAtlasRuntimeFreeGrant } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-store'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'
import { resolveOwnerGeminiGrant, claimOwnerGeminiSession } from '@/lib/atlas/voice-pilot/owner-gemini-session.mjs'
import { serveOwnerGeminiVoice } from '@/lib/atlas/voice-pilot/owner-gemini-stream'
import { watchAtlasVoiceSession } from '@/lib/atlas/voice-pilot/stream-authority'

export const dynamic='force-dynamic'
export const maxDuration=75

export async function GET(req:Request){
 const unavailable=()=>new Response(null,{status:404,headers:{'Cache-Control':'private, no-store'}})
 if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('upgrade')?.toLowerCase()!=='websocket'||req.signal.aborted)return unavailable()
 const freeSelected=process.env.VERCEL_ENV==='production'&&process.env.ATLAS_GEMINI_RUNTIME_FREE==='1'
 const free=runtimeFreeConfig(process.env)
 const grant=freeSelected?null:resolveOwnerGeminiGrant(process.env,process.env.ATLAS_GEMINI_OWNER_USER_ID)
 const userId=free?.owner??grant?.userId
 if(!userId||!await resolveOwnerGeminiPreview(userId)||req.signal.aborted)return unavailable()
 // Capture the short-lived Vercel identity from the admitted request context,
 // not from configuration or a browser-provided credential.
 const freeSubject=free?await readAtlasRuntimeFreeSubject():null
 if(free&&!freeSubject){reportAtlasRuntimeFreeFailure('vercel-oidc');return unavailable()}
 try{
  return await upgradeWebSocket(async socket=>{
   const access=watchAtlasVoiceSession(userId,req.signal)
   try{
    await access.ready
    if(access.signal.aborted||socket.readyState!==1){socket.close(1008);return}
    if(free){
     const result=await claimVerifiedFreeGrant({
      grant:await readAtlasRuntimeFreeGrant(free),signal:access.signal,
      verify:()=>getVerifiedFreeKey(free,()=>freeSubject,fetch,access.signal,reportAtlasRuntimeFreeFailure),
      claim:async lease=>socket.readyState===1&&await claimAtlasRuntimeFreeGrant(lease) && socket.readyState===1,
      open:async (key,deadline)=>{await serveOwnerGeminiVoice(socket,key,deadline,access.signal,{model:'gemini-3.8-live'});return true},
     })
     if(!result&&socket.readyState===1)socket.close(1008)
     return
    }
    if(!grant){socket.close(1008);return}
    const result=await claimOwnerGeminiSession({
     grant,signal:access.signal,
     claim:async ({id,userId})=>{
      const db=createAdminClient()
      const {error}=await (db as any).from('atlas_gemini_preview_claims').insert({grant_id:id,user_id:userId})
      return !error && socket.readyState===1
     },
     open:async deadline=>{await serveOwnerGeminiVoice(socket,grant.key,deadline,access.signal);return true},
    })
    if(!result&&socket.readyState===1)socket.close(1008)
   }finally{access.dispose()}
  },{maxPayload:6400})
 }catch{return unavailable()}
}
