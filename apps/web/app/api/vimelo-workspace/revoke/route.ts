import {resolvePlatformOperator} from '@/lib/auth/platform-operator'
import {exactFields,hasScopeCookie,isUuid,readScopePost,rejectScope,scopeReply,scopeRpc} from '@/lib/auth/vimelo-scoped-server'
export const dynamic='force-dynamic'
export const runtime='nodejs'

// Revocation remains available to the verified owner even if new invitations
// or the guest workspace have been disabled.
export async function POST(request:Request){
 if(hasScopeCookie(request))return rejectScope(403)
 const input=await readScopePost(request)
 if(!input.ok)return rejectScope(input.status)
 const owner=await resolvePlatformOperator()
 if(!owner.ok||!isUuid(owner.userId))return rejectScope(403)
 if(!exactFields(input.body,['memberId'])||!isUuid(input.body.memberId))return rejectScope(400)
 const r=await scopeRpc('vimelo_scope_revoke',{p_owner:owner.userId,p_member_id:input.body.memberId})
 if(!r)return rejectScope(503)
 return r.ok===true?scopeReply({ok:true},200):rejectScope(403)
}
