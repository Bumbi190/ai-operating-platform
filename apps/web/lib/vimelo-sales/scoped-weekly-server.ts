import 'server-only'
import {accessEnabled,digestToken,isToken,scopeRpc} from '@/lib/auth/vimelo-scoped-server'
import {parseWeeklyAction,parseWeeklyView,parseWeeklyHistory} from './weekly-leads.mjs'
const enabled=()=>accessEnabled()&&process.env.VIMELO_WEEKLY_LEADS_ENABLED==='true'
export async function scopedWeeklyView(token:unknown){
 if(!enabled()||!isToken(token))return {state:'disabled' as const}
 const r=await scopeRpc('vimelo_scope_weekly_read',{p_session_hash:digestToken(token)})
 const view=r?.ok===true?parseWeeklyView(r.view):null
 return view?{state:'ready' as const,view}:{state:'unavailable' as const}
}
export async function scopedWeeklyMutation(token:unknown,raw:unknown){
 if(!enabled())return 'disabled'
 if(!isToken(token))return 'not_found'
 const a=parseWeeklyAction(raw)
 if(!a||a.action==='add')return 'invalid'
 const scope={p_session_hash:digestToken(token),p_id:a.id,p_expected:a.expectedVersion}
 const r=a.action==='review'
  ?await scopeRpc('vimelo_scope_weekly_review',{...scope,p_reviewed:a.reviewed})
  :await scopeRpc('vimelo_scope_weekly_progress',{...scope,p_status:a.status,p_note:a.note,p_next_action:a.nextAction,p_assignee:a.assignee})
 if(r?.rateLimited===true)return 'rate_limited'
 if(r?.ok===false)return 'not_found'
 return typeof r?.status==='string'&&['saved','unchanged','conflict','not_found','invalid'].includes(r.status)?r.status:'unavailable'
}
export async function scopedWeeklyHistory(token:unknown,id:string,before:number|null){
 if(!enabled()||!isToken(token))return {state:'not_found' as const}
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)|| !(before===null||Number.isSafeInteger(before)&&before>=1&&before<=2147483646))return {state:'invalid' as const}
 const r=await scopeRpc('vimelo_scope_weekly_events',{p_session_hash:digestToken(token),p_id:id,p_before:before})
 if(r?.rateLimited===true)return {state:'rate_limited' as const}
 if(r?.ok===false)return {state:'not_found' as const}
 const history=r?.ok===true?parseWeeklyHistory(r.history,id,before):null
 return history?{state:'ready' as const,history}:{state:'unavailable' as const}
}
