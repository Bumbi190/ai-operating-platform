import {describe,it,expect} from 'vitest'
import {buildAgentStudioModel, visualIdentity, formatStudioCheckedAt} from '@/lib/agent-studio/model'
import {readFileSync} from 'node:fs'
const p=(id:string,state='active',owner='owner')=>({id,owner_id:owner,name:id,slug:id,color:null,project_lifecycle:{state}})
const a=(id:string,project_id:string)=>({id,project_id,name:id,description:null,model:null})
const w=(id:string,project_id:string,steps:unknown,active=true)=>({id,project_id,name:id,steps,active})
const r=(id:string,project_id:string,workflow_id:string|null,steps_snapshot:unknown)=>({id,project_id,workflow_id,status:'running',steps_snapshot})
function fake(data:Record<string,any[]>,failure:string[]=[],afterRead?:(table:string)=>void){
 const calls:any[]=[]
 const db={from(table:string){
  let rows=data[table]??[], q:any={select(s:string){calls.push([table,'select',s]);return q},eq(k:string,v:string){calls.push([table,'eq',k,v]);rows=rows.filter(x=>x[k]===v);return q},in(k:string,vs:string[]){calls.push([table,'in',k,vs]);rows=rows.filter(x=>vs.includes(x[k]));return q},order(){return q},range(from:number,to:number){rows=rows.slice(from,to+1);return q},then(resolve:any){const result=failure.includes(table)?{error:'failure',data:null}:{data:rows,error:null};afterRead?.(table);return resolve(result)}};return q}}
 return {db,calls}
}
const fixtures={projects:[p('active'),p('archive','archived'),p('trash','trashed'),p('foreign','active','other')],agents:[a('alpha','active'),a('beta','active'),a('archived','archive'),a('other','foreign')],workflows:[w('published','active',[{agent_id:'alpha'}]),w('disabled','active',[{agent_id:'beta'}],false),w('foreign-flow','foreign',[{agent_id:'alpha'}])],runs:[r('running','active','published',[{agent_id:'alpha'}]),r('foreign-run','foreign','foreign-flow',[{agent_id:'beta'}])]}
describe('Agent Studio owner scope and truthful status',()=>{
 it('excludes archived, trashed and foreign projects, uses actual same-project links',async()=>{
  const {db,calls}=fake(fixtures);const m=await buildAgentStudioModel(db,'owner')
  expect(m.projects.map(x=>x.id)).toEqual(['active']);expect(m.projects[0].agents.map(x=>[x.id,x.status,x.running])).toEqual([['alpha','linked',['published']],['beta','idle',[]]])
  expect(m.projects[0].workflowCount).toBe(1);expect(m.projects[0].agents[1].workflows).toEqual([])
  for(const [table,action,key,values] of calls.filter(x=>x[1]==='in')) {expect(['agents','runs','workflows']).toContain(table);expect(key).toBe('project_id');expect(values).toEqual(['active'])}
 })
 it('unknown when running read fails, not idle',async()=>{const {db}=fake(fixtures,['runs']);const m=await buildAgentStudioModel(db,'owner');expect(m.available.runs).toBe(false);expect(m.projects[0].agents.every(x=>x.status==='unknown')).toBe(true)})
 it('unknown on missing immutable snapshot',async()=>{const {db}=fake({...fixtures,runs:[r('running','active','published',null)]});const m=await buildAgentStudioModel(db,'owner');expect(m.projects[0].agents.every(x=>x.status==='unknown')).toBe(true)})
 it('uses snapshot not mutable workflow definition',async()=>{const {db}=fake({...fixtures,runs:[r('running','active','published',[{agent_id:'beta'}])]});const m=await buildAgentStudioModel(db,'owner');expect(m.projects[0].agents.map(x=>x.status)).toEqual(['idle','linked'])})
 it('no data query if no permitted projects',async()=>{const {db,calls}=fake(fixtures);expect((await buildAgentStudioModel(db,'missing')).projects).toEqual([]);expect(calls.every(c=>c[0]==='projects')).toBe(true)})
 it('bad or unavailable lifecycle fails closed',async()=>{const {db}=fake({...fixtures,projects:[p('active','invalid')]});expect((await buildAgentStudioModel(db,'owner')).available.projects).toBe(false)})
 it('workflow error yields unknown instead of fabricated assignment',async()=>{const {db}=fake(fixtures,['workflows']);const m=await buildAgentStudioModel(db,'owner');expect(m.projects[0].agents.every(a=>a.status==='unknown'&&a.workflows===null)).toBe(true)})
 it('discards everything if ownership transfers during aggregate reads',async()=>{
  const data=structuredClone(fixtures);let changed=false
  const {db}=fake(data,[],table=>{if(table==='agents'&&!changed){changed=true;data.projects=data.projects.map(x=>x.id==='active'?{...x,owner_id:'other'}:x)}})
  const m=await buildAgentStudioModel(db,'owner');expect(changed).toBe(true);expect(m.projects).toEqual([]);expect(Object.values(m.available)).toEqual([false,false,false,false])
 })
 it('discards native and reviewed assignment evidence if ownership drifts during assignment read',async()=>{
  const data=structuredClone(fixtures);let changed=false
  const {db}=fake(data,[],table=>{if(table==='agent_studio_responsibilities'&&!changed){changed=true;data.projects=data.projects.map(x=>x.id==='active'?{...x,owner_id:'other'}:x)}})
  const m=await buildAgentStudioModel(db,'owner');expect(changed).toBe(true);expect(m.projects).toEqual([]);expect(m.responsibilities).toEqual({state:'unavailable',items:[]})
 })
 it('revalidates a reused native agent project binding after assignment read',async()=>{
  const owner='owner',project='20000000-0000-4000-8000-000000000001',agent='30000000-0000-4000-8000-000000000001',assignment='40000000-0000-4000-8000-000000000001'
  const checkedAt='2027-01-01T18:17:00Z'
  const data={projects:[p(project),p('other-active')],agents:[a(agent,project)],workflows:[],runs:[],agent_studio_responsibilities:[{id:assignment,owner_id:owner,project_id:project,pending_project_label:null,native_agent_id:agent,role_key:'reviewed-role',role_label:'Fixture role',responsibility:'Reviewed synthetic responsibility',reviewed_at:checkedAt,evidence:[{title:'Synthetic source',kind:'external',state:'active',observedAt:checkedAt,detail:'Reported observation'}]}]}
  let moved=false;const {db}=fake(data,[],table=>{if(table==='agent_studio_responsibilities'&&!moved){moved=true;data.agents=[a(agent,'other-active')]}})
  const m=await buildAgentStudioModel(db,owner,new Date(checkedAt));expect(moved).toBe(true);expect(m.responsibilities).toEqual({state:'unavailable',items:[]})
 })
 it('discards everything if active lifecycle changes during aggregate reads',async()=>{
  const data=structuredClone(fixtures);let changed=false
  const {db}=fake(data,[],table=>{if(table==='workflows'&&!changed){changed=true;data.projects=data.projects.map(x=>x.id==='active'?{...x,project_lifecycle:{state:'archived'}}:x)}})
  const m=await buildAgentStudioModel(db,'owner');expect(changed).toBe(true);expect(m.projects).toEqual([]);expect(Object.values(m.available)).toEqual([false,false,false,false])
 })
 it('discards everything if a formerly archived project becomes active',async()=>{
  const data=structuredClone(fixtures);const {db}=fake(data,[],table=>{if(table==='runs')data.projects=data.projects.map(x=>x.id==='archive'?{...x,project_lifecycle:{state:'active'}}:x)})
  const m=await buildAgentStudioModel(db,'owner');expect(m.projects).toEqual([]);expect(m.available.projects).toBe(false)
 })
 it('renders the checked instant in Swedish Stockholm time, with DST',()=>{
  expect(formatStudioCheckedAt('2026-12-31T12:05:00Z')).toContain('13:05')
  expect(formatStudioCheckedAt('2026-07-01T12:05:00Z')).toContain('14:05')
  expect(formatStudioCheckedAt('2026-12-31T12:05:00Z')).toContain('31 dec')
  const view=readFileSync('components/platform/vnext/AgentStudioView.tsx','utf8')
  expect(view).toContain('Kontrollerad')
  expect(view).toContain('dateTime={model.generatedAt}')
 })
 it('visual avatar deterministic and depends only on source ID',()=>{expect(visualIdentity('a')).toEqual(visualIdentity('a'));expect(visualIdentity('a')).not.toEqual(visualIdentity('b'));expect(visualIdentity('a').signature).toHaveLength(8)})
 it('native route is authenticated and read-only; no form or synthetic identities',()=>{const route=readFileSync('app/(platform)/organisation/agent-studio/page.tsx','utf8');const view=readFileSync('components/platform/vnext/AgentStudioView.tsx','utf8');expect(route).toContain('session.auth.getUser()');expect(route).toContain('user.id');expect(view).not.toContain('<form');expect(view).toContain('OmniraMark');expect(view).toContain('Ingen förslagskö ansluten');expect(view).toContain('inte kopplade till det befintliga Unreal-kontoret')})
})
