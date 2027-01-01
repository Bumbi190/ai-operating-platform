import 'server-only'
import {resolvePlatformOperator} from '@/lib/auth/platform-operator'
import {accessEnabled,invitesEnabled,isUuid,isRow,normalizeDisplayName,scopeRpc} from './vimelo-scoped-server'
export async function activeVimeloSeat(){
 if(!accessEnabled())return null
 const owner=await resolvePlatformOperator()
 if(!owner.ok||!isUuid(owner.userId))return null
 const r=await scopeRpc('vimelo_scope_active_seat',{p_owner:owner.userId})
 if(r?.ok!==true)return null
 if(r.member===null)return {member:null,canInvite:invitesEnabled()}
 if(!isRow(r.member)||!isUuid(r.member.id)||!normalizeDisplayName(r.member.displayName))return null
 return {member:{id:r.member.id,displayName:normalizeDisplayName(r.member.displayName)!},canInvite:invitesEnabled()}
}
