import { readOverviewPages } from '@/lib/overview/read-pages'

type EvidenceKind='external'|'native_history'
type SourceState='active'|'paused'|'unverified'
export type ResponsibilityEvidence={title:string;kind:EvidenceKind;state:SourceState;observedAt:string;detail:string}
export type Responsibility={id:string;projectId:string|null;projectLabel:string;nativeAgentId:string|null;roleLabel:string;responsibility:string;reviewedAt:string;evidence:ResponsibilityEvidence[]}
export type ResponsibilityModel={state:'complete'|'unavailable';items:Responsibility[]}
type ScopeProject={id:string;name:string}
type ScopeAgent={id:string;project_id:string}
const unavailable=():ResponsibilityModel=>({state:'unavailable',items:[]})
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
const clean=(x:unknown,max:number):x is string=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=max&&!/[\x00-\x1f\x7f@]|https?:\/\/|www\./i.test(x)
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))
const safeState=(x:unknown):x is SourceState=>x==='active'||x==='paused'||x==='unverified'
const freshnessMs=24*60*60*1000
export function effectiveSourceState(e:ResponsibilityEvidence,now:Date):SourceState {
 const age=now.getTime()-Date.parse(e.observedAt)
 return e.kind==='external'&&age>=0&&age<=freshnessMs?e.state:'unverified'
}
function evidence(value:unknown,reviewedAt:string,now:Date):ResponsibilityEvidence[]|null {
 if(!Array.isArray(value)||value.length<1||value.length>6)return null
 const out:ResponsibilityEvidence[]=[]
 for(const raw of value){
  if(!raw||typeof raw!=='object')return null
  const e=raw as Record<string,unknown>
  if(Object.keys(e).sort().join(',')!=='detail,kind,observedAt,state,title'||!clean(e.title,120)||!clean(e.detail,200)||!iso(e.observedAt)||!safeState(e.state)||(e.kind!=='external'&&e.kind!=='native_history'))return null
  if(Date.parse(e.observedAt)>Date.parse(reviewedAt)||Date.parse(e.observedAt)>now.getTime())return null
  if(e.kind==='native_history'&&e.state!=='unverified')return null
  out.push({title:e.title,kind:e.kind,state:effectiveSourceState({title:e.title,detail:e.detail,kind:e.kind,observedAt:e.observedAt,state:e.state},now),observedAt:e.observedAt,detail:e.detail})
 }
 return out
}
/** Read-only display projection. Never read or serialize private source refs. */
export async function readResponsibilities(db:any,ownerId:string,projects:ScopeProject[],allOwnedProjectIds:Set<string>,agents:ScopeAgent[]|null,now:Date):Promise<ResponsibilityModel>{
 if(!ownerId||!projects.length)return unavailable()
 const result=await readOverviewPages<Record<string,unknown>>((from,to)=>db.from('agent_studio_responsibilities')
  .select('id,owner_id,project_id,pending_project_label,native_agent_id,role_key,role_label,responsibility,evidence,reviewed_at')
  .eq('owner_id',ownerId).order('id').range(from,to))
 if(result.state!=='complete'||result.rows.length>100)return unavailable()
 const projectMap=new Map(projects.map(p=>[p.id,p]))
 const keys=new Set<string>(),nativeIds=new Set<string>(),out:Responsibility[]=[]
 for(const row of result.rows){
  if(row.owner_id!==ownerId||!uuid(row.id)||typeof row.role_key!=='string'||!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(row.role_key)||keys.has(row.role_key)||!clean(row.role_label,100)||!clean(row.responsibility,220)||!iso(row.reviewed_at)||Date.parse(row.reviewed_at)>now.getTime())return unavailable()
  keys.add(row.role_key)
  let project:ScopeProject|undefined
  if(row.project_id!==null){
   if(!uuid(row.project_id)||row.pending_project_label!==null)return unavailable()
   // Archive/trash stays hidden. Unknown/transferred project fails closed.
   if(!allOwnedProjectIds.has(row.project_id))return unavailable()
   project=projectMap.get(row.project_id)
   if(!project)continue
  }else if(!clean(row.pending_project_label,100)||row.native_agent_id!==null)return unavailable()
  if(row.native_agent_id!==null){
   if(!uuid(row.native_agent_id)||!project||!agents||nativeIds.has(row.native_agent_id)||!agents.some(a=>a.id===row.native_agent_id&&a.project_id===project!.id))return unavailable()
   nativeIds.add(row.native_agent_id)
  }
  const sources=evidence(row.evidence,row.reviewed_at,now)
  if(!sources)return unavailable()
  out.push({id:row.id,projectId:project?.id??null,projectLabel:project?.name??String(row.pending_project_label),nativeAgentId:row.native_agent_id,roleLabel:row.role_label,responsibility:row.responsibility,reviewedAt:row.reviewed_at,evidence:sources})
 }
 return {state:'complete',items:out.sort((a,b)=>a.projectLabel.localeCompare(b.projectLabel,'sv')||a.roleLabel.localeCompare(b.roleLabel,'sv'))}
}
