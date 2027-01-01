import {resolvePlatformOperator} from '@/lib/auth/platform-operator'
import {digestToken,exactFields,expiresWithin,hasScopeCookie,invitesEnabled,isUuid,mintToken,normalizeDisplayName,normalizeEmail,readScopePost,rejectScope,scopeReply,scopeRpc,VIMELO_ORIGIN} from '@/lib/auth/vimelo-scoped-server'
import {VIMELO_SCOPE_PAGE} from '@/lib/auth/vimelo-scoped-paths'
export const dynamic='force-dynamic'
export const runtime='nodejs'

// Creates a single private, short-lived capability for owner-approved delivery.
// No mail API, Supabase Auth invite, global role, user creation or listing.
export async function POST(request:Request){
 if(!invitesEnabled())return rejectScope(503)
 if(hasScopeCookie(request))return rejectScope(403)
 const input=await readScopePost(request)
 if(!input.ok)return rejectScope(input.status)
 const owner=await resolvePlatformOperator()
 if(!owner.ok||!isUuid(owner.userId))return rejectScope(403)
 if(!exactFields(input.body,['email','displayName']))return rejectScope(400)
 const email=normalizeEmail(input.body.email),displayName=normalizeDisplayName(input.body.displayName)
 if(!email||!displayName||email===normalizeEmail(owner.email))return rejectScope(400)
 const token=mintToken()
 const r=await scopeRpc('vimelo_scope_issue',{p_owner:owner.userId,p_email:email,p_display_name:displayName,p_invite_hash:digestToken(token)})
 if(!r)return rejectScope(503)
 if(r.ok!==true)return rejectScope(403)
 if(!isUuid(r.memberId)||!expiresWithin(r.expiresAt,86400))return rejectScope(503)
 return scopeReply({ok:true,memberId:r.memberId,expiresAt:r.expiresAt,inviteUrl:VIMELO_ORIGIN+VIMELO_SCOPE_PAGE+'#invite='+token},201)
}
