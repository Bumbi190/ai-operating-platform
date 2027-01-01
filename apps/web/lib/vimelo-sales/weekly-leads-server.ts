import 'server-only'
import {getProjectBySlug} from '@/lib/project/get-project'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {isVimeloProject,VIMELO_PROJECT_ID} from './hub.mjs'
import {parseWeeklyAction,parseWeeklyView,parseWeeklyHistory,type WeeklyView,type WeeklyHistory} from './weekly-leads.mjs'

type Owner={projectId:typeof VIMELO_PROJECT_ID;ownerId:string}
type ScopedRpc={rpc(name:'vimelo_weekly_leads_read'|'vimelo_weekly_leads_add'|'vimelo_weekly_leads_review'|'vimelo_weekly_leads_progress'|'vimelo_weekly_lead_events_read',args:Record<string,unknown>):PromiseLike<{data:unknown;error:{code?:string}|null}>}
type ReadResult={state:'disabled'|'unavailable'}|{state:'ready';view:WeeklyView}
type MutationResult='added'|'saved'|'unchanged'|'duplicate'|'full'|'conflict'|'not_found'|'invalid'|'disabled'|'unavailable'

const enabled=()=>process.env.VIMELO_WEEKLY_LEADS_ENABLED==='true'

/** RLS project resolver + explicit session owner. Neither project nor actor
 * originates in the request body. The RPC independently rechecks ownership. */
async function owner():Promise<Owner|null>{
 try{
  const project=await getProjectBySlug('vimelo')
  if(!project||!isVimeloProject(project))return null
  const sessionDb=await createClient()
  const {data:{user},error:authError}=await sessionDb.auth.getUser()
  if(authError||!user)return null
  const {data:owned,error}=await sessionDb.from('projects').select('id,slug').eq('id',project.id).eq('owner_id',user.id).maybeSingle()
  if(error||!owned||owned.id!==VIMELO_PROJECT_ID||owned.slug!=='vimelo')return null
  return {projectId:VIMELO_PROJECT_ID,ownerId:user.id}
 }catch{return null}
}
export async function loadWeeklyLeads():Promise<ReadResult|null>{
 const principal=await owner()
 if(!principal)return null
 if(!enabled())return {state:'disabled'}
 try{
  const db=createAdminClient() as unknown as ScopedRpc
  const {data,error}=await db.rpc('vimelo_weekly_leads_read',{p_project:principal.projectId,p_owner:principal.ownerId})
  const view=error?null:parseWeeklyView(data)
  return view?{state:'ready',view}:{state:'unavailable'}
 }catch{return {state:'unavailable'}}
}
export async function mutateWeeklyLead(raw:unknown):Promise<MutationResult>{
 const action=parseWeeklyAction(raw)
 if(!action)return 'invalid'
 const principal=await owner()
 if(!principal)return 'not_found'
 if(!enabled())return 'disabled'
 try{
  const db=createAdminClient() as unknown as ScopedRpc
  const scope={p_project:principal.projectId,p_owner:principal.ownerId}
  const {data,error}=action.action==='add'
    ?await db.rpc('vimelo_weekly_leads_add',{...scope,p_lead:action.lead})
    :action.action==='review'
      ?await db.rpc('vimelo_weekly_leads_review',{...scope,p_id:action.id,p_reviewed:action.reviewed,p_expected:action.expectedVersion})
      :await db.rpc('vimelo_weekly_leads_progress',{...scope,p_id:action.id,p_expected:action.expectedVersion,p_status:action.status,p_note:action.note,p_next_action:action.nextAction,p_assignee:action.assignee})
  if(error)return error.code==='42501'?'not_found':error.code==='22023'?'invalid':'unavailable'
  const status=data&&typeof data==='object'&&'status' in data?data.status:null
  if(action.action==='add'&&(status==='added'||status==='duplicate'||status==='full'))return status
  if(action.action!=='add'&&(status==='saved'||status==='unchanged'||status==='conflict'||status==='not_found'))return status
  return 'unavailable'
 }catch{return 'unavailable'}
}

type HistoryResult={state:'ready';history:WeeklyHistory}|{state:'not_found'|'disabled'|'unavailable'|'invalid'}
export async function loadWeeklyHistory(id:string,before:number|null):Promise<HistoryResult>{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||
  !(before===null||Number.isSafeInteger(before)&&before>=1&&before<=2147483646))return {state:'invalid'}
 const principal=await owner()
 if(!principal)return {state:'not_found'}
 if(!enabled())return {state:'disabled'}
 try{
  const db=createAdminClient() as unknown as ScopedRpc
  const {data,error}=await db.rpc('vimelo_weekly_lead_events_read',{p_project:principal.projectId,p_owner:principal.ownerId,p_id:id,p_before:before})
  if(error)return {state:error.code==='42501'?'not_found':'unavailable'}
  if(data===null)return {state:'not_found'}
  const history=parseWeeklyHistory(data,id,before)
  return history?{state:'ready',history}:{state:'unavailable'}
 }catch{return {state:'unavailable'}}
}
