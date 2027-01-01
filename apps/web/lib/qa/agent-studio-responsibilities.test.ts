import {describe,it,expect} from 'vitest'
import {readResponsibilities,effectiveSourceState,type ResponsibilityEvidence} from '@/lib/agent-studio/responsibilities'
import {visualIdentity} from '@/lib/agent-studio/model'
import {readFileSync} from 'node:fs'
const owner='10000000-0000-4000-8000-000000000001',foreign='10000000-0000-4000-8000-000000000002',project='20000000-0000-4000-8000-000000000001',archive='20000000-0000-4000-8000-000000000002'
const agent='30000000-0000-4000-8000-000000000001',id='40000000-0000-4000-8000-000000000001',id2='40000000-0000-4000-8000-000000000002'
const now=new Date('2027-01-01T18:17:00Z')
const e:ResponsibilityEvidence={kind:'external',title:'Synthetic existing schedule',state:'active',observedAt:'2027-01-01T18:16:00Z',detail:'Reported observation; no execution.'}
const row=(patch:Record<string,unknown>={})=>({id,owner_id:owner,project_id:project,pending_project_label:null,native_agent_id:agent,role_key:'owner-reused-role',role_label:'Reviewed fixture role',responsibility:'Existing workflow responsibility',reviewed_at:'2027-01-01T18:17:00Z',evidence:[e],private_source_refs:['PRIVATE_REFERENCE_DO_NOT_RENDER'],...patch})
const makeDb=(rows:any[],{ignoreOwner=false,error=false}={})=>{
 const calls:unknown[][]=[]
 return {calls,db:{from(table:string){calls.push(['from',table]);let list=rows;const q={select(fields:string){calls.push(['select',fields]);return q},eq(key:string,value:string){calls.push(['eq',key,value]);if(!ignoreOwner)list=list.filter(r=>r[key]===value);return q},order(){return q},range(a:number,b:number){list=list.slice(a,b+1);return q},then(resolve:any){return resolve({data:error?null:list,error:error?'missing table':null})}};return q}}}
}
const run=(rows:any[],opts?:{ignoreOwner?:boolean;error?:boolean},n=now)=>{
 const {db,calls}=makeDb(rows,opts)
 return {calls,result:readResponsibilities(db,owner,[{id:project,name:'Fixture project'}],new Set([project,archive]),[{id:agent,project_id:project}],n)}
}
describe('reviewed responsibilities only',()=>{
 it('owner scoped, reuse native identity and never serialize private source reference',async()=>{
  const {result,calls}=run([row(),row({id:id2,role_key:'new-role',native_agent_id:null}),row({id:'40000000-0000-4000-8000-000000000003',owner_id:foreign,role_key:'foreign-role'})])
  const m=await result;expect(m.state).toBe('complete');expect(m.items).toHaveLength(2)
  expect(calls).toContainEqual(['eq','owner_id',owner]);expect(JSON.stringify(calls)).not.toContain('private_source_refs')
  expect(JSON.stringify(m)).not.toContain('PRIVATE_REFERENCE_DO_NOT_RENDER');expect(JSON.stringify(m)).not.toContain(owner)
  expect(m.items.find(x=>x.nativeAgentId)?.nativeAgentId).toBe(agent)
  const proposed=m.items.find(x=>!x.nativeAgentId)!;expect(visualIdentity(proposed.id)).toEqual(visualIdentity(id2))
 })
 it('keeps pending project explicitly separate, hides archived and does not create agent',async()=>{
  const {result}=run([row({project_id:null,pending_project_label:'Synthetic unmapped project',native_agent_id:null}),row({id:id2,project_id:archive,native_agent_id:null,role_key:'archived-role'})])
  const m=await result;expect(m.state).toBe('complete');expect(m.items).toHaveLength(1);expect(m.items[0].projectId).toBeNull();expect(m.items[0].nativeAgentId).toBeNull()
 })
 it('fails closed foreign row, stale transferred project, cross-project agent, duplicate binding and malformed evidence',async()=>{
  for(const rows of [
   [row({owner_id:foreign})],
   [row({project_id:foreign})],
   [row({native_agent_id:id2})],
   [row(),row({id:id2,role_key:'another-role'})],
   [row({evidence:[{...e,secret:'wrong'}]})],
   [row({evidence:[{...e,detail:'https://example.invalid/private'}]})],
   [row({native_agent_id:agent,project_id:null,pending_project_label:'Pending'})],
  ]){expect(await run(rows,{ignoreOwner:true}).result).toEqual({state:'unavailable',items:[]})}
 })
 it('fades source reports to unknown after 24 hours, never treats native history as live',async()=>{
  expect(effectiveSourceState(e,new Date('2027-01-02T18:16:01Z'))).toBe('unverified')
  expect(effectiveSourceState({...e,state:'paused'},now)).toBe('paused')
  expect(effectiveSourceState({...e,kind:'native_history'},now)).toBe('unverified')
  const m=await run([row()],undefined,new Date('2027-01-03T18:17:00Z')).result;expect(m.items[0].evidence[0].state).toBe('unverified')
  expect(await run([row({evidence:[{...e,kind:'native_history'}]})]).result).toEqual({state:'unavailable',items:[]})
 })
 it('missing table is neutral, no fixture fallback, no forms or writes',async()=>{
  expect(await run([],{error:true}).result).toEqual({state:'unavailable',items:[]})
  const src=readFileSync('lib/agent-studio/responsibilities.ts','utf8'),view=readFileSync('components/platform/vnext/AgentStudioView.tsx','utf8')
  expect(src).not.toMatch(/\.insert\(|\.update\(|\.delete\(|\.rpc\(/)
  expect(view).toContain('!native&&');expect(view).toContain('Ingen f\u00f6rslagsk\u00f6 ansluten');expect(view).not.toContain('<form')
 })
})
