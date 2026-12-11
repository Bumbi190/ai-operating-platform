import { upgradeWebSocket } from '@vercel/functions'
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
 const grant=resolveOwnerGeminiGrant(process.env,process.env.ATLAS_GEMINI_OWNER_USER_ID)
 if(!grant||!await resolveOwnerGeminiPreview()||req.signal.aborted)return unavailable()
 try{
  return await upgradeWebSocket(async socket=>{
   const access=watchAtlasVoiceSession(grant.userId,req.signal)
   try{
    await access.ready
    if(access.signal.aborted||socket.readyState!==1){socket.close(1008);return}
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
