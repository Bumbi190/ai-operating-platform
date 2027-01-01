import { getAllowedProjectIds } from '@/lib/atlas/isolation'
import { projectLifecycleState } from '@/lib/project/lifecycle/list'
import { readOverviewPages } from '@/lib/overview/read-pages'
import { readResponsibilities, type ResponsibilityModel } from './responsibilities'

type ProjectRow = {id:string; owner_id:string; name:string; slug:string; color:string|null; project_lifecycle?:unknown}
type AgentRow = {id:string; project_id:string; name:string; description:string|null; model:string|null}
type WorkflowRow = {id:string; project_id:string; name:string; active:boolean; steps:unknown}
type RunRow = {id:string; project_id:string; workflow_id:string|null; status:string; steps_snapshot:unknown}
export type StudioAgent = {id:string; name:string; description:string|null; model:string|null; workflows:string[]|null; running:string[]; status:'linked'|'idle'|'unknown'}
export type StudioProject = {id:string; name:string; agents:StudioAgent[]; workflowCount:number|null}
export type AgentStudioModel = {projects:StudioProject[]; available:{projects:boolean;agents:boolean;workflows:boolean;runs:boolean}; generatedAt:string; responsibilities?:ResponsibilityModel}
const blank = (now:Date):AgentStudioModel => ({projects:[],available:{projects:false,agents:false,workflows:false,runs:false},generatedAt:now.toISOString(),responsibilities:{state:'unavailable',items:[]}})
const label = (v:unknown,max=120):string => typeof v==='string' ? v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max) : ''
function agentIds(steps:unknown):Set<string>|null {
  if(!Array.isArray(steps)) return null
  const ids=new Set<string>()
  for(const s of steps){
    if(!s || typeof s!=='object' || typeof s.agent_id!=='string' || !s.agent_id) return null
    ids.add(s.agent_id)
  }
  return ids
}
// Identity derived solely from the immutable registry ID, never a display name,
// role or task. Presentation only: it carries no authority or Office binding.
export function visualIdentity(id:string){
  let hash=2166136261
  for(const c of id){hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0}
  return {hue:180+hash%85, form:(hash>>>7)%4, visor:(hash>>>13)%3, emblem:(hash>>>20)%4, signature:hash.toString(16).padStart(8,'0').toUpperCase()}
}

export function formatStudioCheckedAt(value:string):string {
  const date=new Date(value)
  if(!Number.isFinite(date.getTime()))return 'okänd tid'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Europe/Stockholm', day:'numeric', month:'short', year:'numeric',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23',
  }).format(date)
}
type ScopeSnapshot = { projects:ProjectRow[]; lifecycle:Map<string,ReturnType<typeof projectLifecycleState>> }
async function readStudioScope(db:any,userId:string):Promise<ScopeSnapshot|null>{
  const allowed=new Set(await getAllowedProjectIds(db,userId))
  const p=await readOverviewPages<ProjectRow>((from,to)=>db.from('projects').select('id,owner_id,name,slug,color,project_lifecycle(state)').eq('owner_id',userId).order('id').range(from,to))
  if(p.state!=='complete'||p.rows.length!==allowed.size||p.rows.some(r=>r.owner_id!==userId||!allowed.has(r.id)||!label(r.name)))return null
  try{
    // Store canonical values, not mutable row objects. Compare every owned ID
    // and lifecycle, including inactive projects, after the aggregate reads.
    const lifecycle=new Map(p.rows.map(r=>[r.id,projectLifecycleState(r)] as const))
    return {projects:p.rows.filter(r=>lifecycle.get(r.id)==='active'),lifecycle}
  }catch{return null}
}
function sameScope(before:ScopeSnapshot,after:ScopeSnapshot|null):after is ScopeSnapshot{
  return after!==null && before.lifecycle.size===after.lifecycle.size &&
    [...before.lifecycle].every(([id,state])=>after.lifecycle.get(id)===state)
}

export async function buildAgentStudioModel(db:any,userId:string,now=new Date()):Promise<AgentStudioModel>{
  const model=blank(now)
  if(!userId)return model
  const initialScope=await readStudioScope(db,userId)
  if(!initialScope)return model
  const ids=initialScope.projects.map(p=>p.id), scope=new Set(ids)
  if(!ids.length){
    if(!sameScope(initialScope,await readStudioScope(db,userId)))return model
    model.available={projects:true,agents:true,workflows:true,runs:true};return model
  }
  const [a,w,r]=await Promise.all([
    readOverviewPages<AgentRow>((from,to)=>db.from('agents').select('id,project_id,name,description,model').in('project_id',ids).order('id').range(from,to)),
    readOverviewPages<WorkflowRow>((from,to)=>db.from('workflows').select('id,project_id,name,active,steps').in('project_id',ids).order('id').range(from,to)),
    readOverviewPages<RunRow>((from,to)=>db.from('runs').select('id,project_id,workflow_id,status,steps_snapshot').in('project_id',ids).eq('status','running').order('id').range(from,to)),
  ])
  let responsibilityRead=await readResponsibilities(db,userId,initialScope.projects,new Set(initialScope.lifecycle.keys()),a.state==='complete'&&a.rows.every(x=>scope.has(x.project_id)&&!!label(x.name))?a.rows:null,now)
  // Review bindings use native IDs, not matching names. Revalidate each before
  // the final project-scope check, in case the agent moved or was removed.
  const reused=responsibilityRead.items.filter(item=>item.nativeAgentId!==null)
  if(reused.length){
    const nativeIds=reused.map(item=>item.nativeAgentId!)
    const current=await readOverviewPages<AgentRow>((from,to)=>db.from('agents').select('id,project_id').in('project_id',ids).in('id',nativeIds).order('id').range(from,to))
    if(current.state!=='complete'||current.rows.length!==reused.length||reused.some(item=>!current.rows.some(row=>row.id===item.nativeAgentId&&row.project_id===item.projectId)))responsibilityRead={state:'unavailable',items:[]}
  }
  // The aggregates are admin reads against the first allowlist. Do not
  // serialize any of them if ownership or lifecycle drifted mid-request.
  const finalScope=await readStudioScope(db,userId)
  if(!sameScope(initialScope,finalScope))return model
  const projects=finalScope.projects
  model.available.projects=true
  model.responsibilities=responsibilityRead
  model.available.agents=a.state==='complete'&&a.rows.every(x=>scope.has(x.project_id)&&!!label(x.name))
  model.available.workflows=w.state==='complete'&&w.rows.every(x=>scope.has(x.project_id)&&!!label(x.name)&&typeof x.active==='boolean'&&(!x.active||agentIds(x.steps)!==null))
  model.available.runs=r.state==='complete'&&r.rows.every(x=>scope.has(x.project_id)&&x.status==='running')
  const agents=model.available.agents?a.rows:[]
  const workflows=model.available.workflows?w.rows:[]
  const runs=model.available.runs?r.rows:[]
  model.projects=projects.map(project=>{
    const pw=workflows.filter(x=>x.project_id===project.id)
    const activeWorkflows=pw.filter(w=>w.active)
    const pr=runs.filter(x=>x.project_id===project.id)
    const runLinks=pr.map(run=>({workflow:pw.find(w=>w.id===run.workflow_id),ids:agentIds(run.steps_snapshot)}))
    // A marketing run can have no workflow and no agent steps; don't infer a
    // registered agent. A legacy workflow run without a snapshot is uncertain.
    const projectActivityKnown=model.available.runs&&model.available.workflows&&runLinks.every((link,i)=>pr[i].workflow_id===null?true:!!link.workflow&&link.ids!==null)
    return {id:project.id,name:label(project.name),workflowCount:model.available.workflows?activeWorkflows.length:null,
      agents:agents.filter(x=>x.project_id===project.id).map(agent=>{
        const linked=runLinks.filter(link=>link.workflow&&link.ids?.has(agent.id)).map(link=>label(link.workflow!.name))
        return {id:agent.id,name:label(agent.name),description:label(agent.description,160)||null,model:label(agent.model)||null,
          workflows:model.available.workflows?activeWorkflows.filter(w=>agentIds(w.steps)?.has(agent.id)).map(w=>label(w.name)):null,
          running:[...new Set(linked)],status:linked.length?'linked':projectActivityKnown?'idle':'unknown'} as StudioAgent
      }).sort((a,b)=>a.name.localeCompare(b.name,'sv'))}
    }).sort((a,b)=>a.name.localeCompare(b.name,'sv'))
  return model
}
