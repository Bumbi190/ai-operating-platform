import {accessEnabled,digestToken,exactFields,readScopeCookie,readScopePost,rejectScope,scopeReply,scopeRpc,setScopeCookie} from '@/lib/auth/vimelo-scoped-server'
export const dynamic='force-dynamic'
export const runtime='nodejs'
export async function POST(request:Request){
 const input=await readScopePost(request)
 if(!input.ok)return rejectScope(input.status)
 if(!exactFields(input.body,[]))return rejectScope(400)
 const session=readScopeCookie(request)
 if(session){
   const r=await scopeRpc('vimelo_scope_logout',{p_session_hash:digestToken(session)})
   if(r?.ok!==true){
     // If the entire scoped feature has been disabled, avoid trapping a
     // browser behind a stale guest cookie. Never claim backend revocation.
     if(!accessEnabled()){
       const response=scopeReply({ok:false,localCookieCleared:true},503);setScopeCookie(response,'',0);return response
     }
     return rejectScope(503)
   }
 }
 const response=scopeReply({ok:true},200)
 setScopeCookie(response,'',0)
 return response
}
