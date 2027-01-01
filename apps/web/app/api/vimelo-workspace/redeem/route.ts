import {accessEnabled,digestToken,exactFields,expiresWithin,isToken,mintToken,readScopePost,rejectScope,scopeReply,scopeRpc,setScopeCookie,VIMELO_SESSION_MAX_SECONDS} from '@/lib/auth/vimelo-scoped-server'
export const dynamic='force-dynamic'
export const runtime='nodejs'

export async function POST(request:Request){
 if(!accessEnabled())return rejectScope(503)
 const input=await readScopePost(request)
 if(!input.ok)return rejectScope(input.status)
 if(!exactFields(input.body,['token'])||!isToken(input.body.token))return rejectScope(400)
 const session=mintToken()
 const r=await scopeRpc('vimelo_scope_redeem',{p_invite_hash:digestToken(input.body.token),p_session_hash:digestToken(session)})
 if(!r)return rejectScope(503)
 if(r.ok!==true)return rejectScope(r.rateLimited===true?429:403)
 const maxAge=expiresWithin(r.expiresAt,VIMELO_SESSION_MAX_SECONDS)
 if(!maxAge)return rejectScope(503)
 const response=scopeReply({ok:true},200)
 setScopeCookie(response,session,maxAge)
 return response
}
