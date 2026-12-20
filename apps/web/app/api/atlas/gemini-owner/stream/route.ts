import { readCryptoQuote } from '@/lib/atlas/voice-pilot/live-crypto-quote'
import { searchPublicWeb } from '@/lib/atlas/voice-pilot/live-web-search'
import { liveProjects, liveProject, liveMemory, liveRoute, liveCarMarket } from '@/lib/atlas/voice-pilot/live-owner-data'
import { readProject } from '@/lib/atlas/voice-pilot/owner-projects'
import { upgradeWebSocket } from '@vercel/functions'
import { readAtlasRuntimeFreeSubject, reportAtlasRuntimeFreeFailure } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-verification'
import { runtimeFreeConfig, runtimeAssistantConfig, runtimePaidDemoConfig, openVerifiedVoiceTrial, openVerifiedPaidDemo, claimVerifiedFreeGrant, getVerifiedFreeKey } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-free.mjs'
import { readAtlasRuntimeFreeGrant, claimAtlasRuntimeFreeGrant, admitAtlasRuntimePaidDemo } from '@/lib/atlas/voice-pilot/owner-gemini-runtime-store'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveOwnerGeminiPreview } from '@/lib/atlas/voice-pilot/owner-gemini-access'
import { resolveOwnerGeminiGrant, claimOwnerGeminiSession } from '@/lib/atlas/voice-pilot/owner-gemini-session.mjs'
import { serveOwnerGeminiVoice } from '@/lib/atlas/voice-pilot/owner-gemini-stream'
import { watchAtlasVoiceSession } from '@/lib/atlas/voice-pilot/stream-authority'

export const dynamic='force-dynamic'
// Vercel infrastructure limit. There is no separate conversation timer for the owner trial.
export const maxDuration=800

export async function GET(req:Request){
 const unavailable=()=>new Response(null,{status:404,headers:{'Cache-Control':'private, no-store'}})
 if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('upgrade')?.toLowerCase()!=='websocket'||req.signal.aborted)return unavailable()
 const phone=new URL(req.url).searchParams.get('call')==='1'
 // The paid owner explicitly opts in for this call. Free and preview grants stay audio-only.
 const shareProjects=phone && new URL(req.url).searchParams.get('projects')==='1'
 const freeSelected=process.env.VERCEL_ENV==='production'&&process.env.ATLAS_GEMINI_RUNTIME_FREE==='1'
 const paidSelected=process.env.VERCEL_ENV==='production'&&process.env.ATLAS_GEMINI_RUNTIME_PAID_DEMO==='1'
 const assist=runtimeAssistantConfig(process.env)
 const query=new URL(req.url).searchParams
 const system=query.get('assist')
 const withMemory=query.get('memory')==='1'
 if(process.env.ATLAS_GEMINI_RUNTIME_ASSIST!==undefined&&!assist)return unavailable()
 if(assist){
  if(!phone||shareProjects||!['system','audio'].includes(system??'')||(withMemory&&system!=='system'))return unavailable()
 }else if(system!==null||withMemory)return unavailable()
 const paid=assist?null:runtimePaidDemoConfig(process.env)
 if(paidSelected&&!paid&&!assist)return unavailable()
 // Require explicit consent from the new UI. A stale demo tab cannot consume this trial.
 const wantsTrial=new URL(req.url).searchParams.get('trial')==='1'
 if(wantsTrial!==Boolean(paid?.trialId)||(wantsTrial&&(!phone||shareProjects)))return unavailable()
 const free=paidSelected?null:runtimeFreeConfig(process.env)
 const runtime=assist??paid??free
 const grant=(freeSelected||paidSelected)?null:resolveOwnerGeminiGrant(process.env,process.env.ATLAS_GEMINI_OWNER_USER_ID)
 const userId=runtime?.owner??grant?.userId
 if(!userId||!await resolveOwnerGeminiPreview(userId)||req.signal.aborted)return unavailable()
 // Capture the short-lived Vercel identity from the admitted request context,
 // not from configuration or a browser-provided credential.
 const freeSubject=runtime?await readAtlasRuntimeFreeSubject():null
 if(runtime&&!freeSubject){reportAtlasRuntimeFreeFailure('vercel-oidc');return unavailable()}
 try{
  return await upgradeWebSocket(async socket=>{
   const access=watchAtlasVoiceSession(userId,req.signal)
   try{
    await access.ready
    if(access.signal.aborted||socket.readyState!==1){socket.close(1008);return}
    if(assist){
     const key=await getVerifiedFreeKey(assist,()=>freeSubject,fetch,access.signal,reportAtlasRuntimeFreeFailure)
     if(!key||access.signal.aborted||socket.readyState!==1||!await resolveOwnerGeminiPreview(userId)){
      if(socket.readyState===1)socket.close(1008)
      return
     }
     await serveOwnerGeminiVoice(socket,key,null,access.signal,{
       model:'gemini-3.8-live',phone:true,singleTrial:true,
       system:system==='system'?{
        memory:withMemory,
        web:(query,s)=>searchPublicWeb(key,query,s),
        carMarket:s=>liveCarMarket(userId,s),
        quote:readCryptoQuote,
        projects:s=>liveProjects(userId,s),
        route:(requested,s)=>liveRoute(userId,requested,s),
        status:(slug,s)=>liveProject(userId,slug,s,withMemory),
        recall:(q,slug,s)=>liveMemory(userId,q,slug,s,withMemory)
       }:undefined,
     })
     return
    }
    if(paid?.trialId){
     const result=await openVerifiedVoiceTrial({
      config:paid,signal:access.signal,
      verify:()=>getVerifiedFreeKey(paid,()=>freeSubject,fetch,access.signal,reportAtlasRuntimeFreeFailure),
      claim:async (id,owner)=>{
       if(socket.readyState!==1||access.signal.aborted)return false
       const {error}=await (createAdminClient() as any).from('atlas_gemini_preview_claims').insert({grant_id:id,user_id:owner})
       if(error?.code==='23505')return 'used'
       return error===null&&socket.readyState===1&&!access.signal.aborted
      },
      open:key=>serveOwnerGeminiVoice(socket,key,null,access.signal,{model:'gemini-3.8-live',phone:true,singleTrial:true}),
     })
     if(result!=='opened'&&socket.readyState===1)socket.close(result==='used'?4409:1008)
     return
    }
    if(paid){
     const result=await openVerifiedPaidDemo({config:paid,signal:access.signal,
      verify:()=>getVerifiedFreeKey(paid,()=>freeSubject,fetch,access.signal,reportAtlasRuntimeFreeFailure),
      admit:async c=>socket.readyState===1?admitAtlasRuntimePaidDemo(c):null,
      open:async (key,deadline)=>{await serveOwnerGeminiVoice(socket,key,deadline,access.signal,{model:'gemini-3.8-live',phone,
        read:shareProjects ? (slug,signal)=>readProject(userId,slug,signal) : undefined});return true},
     })
     if(!result&&socket.readyState===1)socket.close(1008)
     return
    }
    if(free){
     const result=await claimVerifiedFreeGrant({
      grant:await readAtlasRuntimeFreeGrant(free),signal:access.signal,
      verify:()=>getVerifiedFreeKey(free,()=>freeSubject,fetch,access.signal,reportAtlasRuntimeFreeFailure),
      claim:async lease=>socket.readyState===1&&await claimAtlasRuntimeFreeGrant(lease) && socket.readyState===1,
      open:async (key,deadline)=>{await serveOwnerGeminiVoice(socket,key,deadline,access.signal,{model:'gemini-3.8-live',phone});return true},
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
     open:async deadline=>{await serveOwnerGeminiVoice(socket,grant.key,deadline,access.signal,{phone});return true},
    })
    if(!result&&socket.readyState===1)socket.close(1008)
   }finally{access.dispose()}
  },{maxPayload:assist&&system==='system'?146000:6400})
 }catch{return unavailable()}
}
