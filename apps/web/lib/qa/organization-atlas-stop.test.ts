// Real collaborator route, Anthropic adapter, canonical stop and spend gate.
// Only session, read scope, DB, ledger and SDK I/O are mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const PROJECT = '11111111-1111-4111-8111-111111111111'
const OTHER_PROJECT = '22222222-2222-4222-8222-222222222222'
const UNAVAILABLE_PROJECT = '33333333-3333-4333-8333-333333333333'
function projectStop(projectPaused: boolean) {
 return {data:[{global_paused:false,project_requested:true,project_found:true,project_paused:projectPaused}],error:null}
}
const s = vi.hoisted(() => ({ role: { active: true, role: 'collaborator' },
  ids: [] as string[], rpc: vi.fn(), create: vi.fn(), construct: vi.fn(), reserve: vi.fn(),
  release: vi.fn(), settle: vi.fn(), intent: vi.fn(), log: vi.fn(),
  rows: {} as Record<string, unknown[]>,
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'fixture-collaborator'}},error:null})}})}))
vi.mock('@/lib/auth/organization-project-read',()=>({resolveOrganizationReadScope:async()=>({role:s.role,projectIds:s.ids})}))
vi.mock('@/lib/cost/spend-gate-flag',()=>({isSpendGateEnforced:()=>true}))
vi.mock('@/lib/cost/rates',()=>({getRates:async()=>({usd_sek:10})}))
vi.mock('@/lib/cost/advisory-override',()=>({recordAdvisoryOverride:async()=>{}}))
vi.mock('@/lib/cost/track',()=>({logLlmCost:s.log}))
vi.mock('@/lib/cost/budget-gate',()=>({reserveSpend:s.reserve,settleSpend:s.settle,releaseSpend:s.release,markSpendDispatchIntent:s.intent,openOverrideReservation:async()=>null}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>({
 rpc:s.rpc,
 from:(table:string)=>{
  const reply={data:s.rows[table]??[],error:null}
  const chain={
   select:()=>chain,eq:()=>chain,in:()=>chain,order:()=>chain,limit:()=>chain,
   maybeSingle:async()=>({data:{id:PROJECT},error:null}),
   then:(resolve:(value:typeof reply)=>unknown)=>Promise.resolve(reply).then(resolve),
  }
  return chain
 },
})}))
vi.mock('@anthropic-ai/sdk',()=>({default:class{
 constructor(options:unknown){s.construct(options)}
 messages={create:s.create}
}}))
import { POST } from '@/app/api/organization/atlas/route'
const req=()=>new Request('https://fixture.invalid/api/organization/atlas',{method:'POST',headers:{origin:'https://fixture.invalid','content-type':'application/json'},body:JSON.stringify({question:'Status?'})})
beforeEach(()=>{
 vi.clearAllMocks();vi.stubEnv('ANTHROPIC_API_KEY','fixture-key')
 s.role={active:true,role:'collaborator'};s.ids=[PROJECT]
 s.rows={projects:[{id:PROJECT,name:'Synthetic project',slug:'fixture'}]}
 s.reserve.mockResolvedValue({allowed:true,wouldAllow:true,advisoryOverride:false,reason:'ok',reservationId:'fixture-res'})
 s.intent.mockResolvedValue(true);s.release.mockResolvedValue(undefined);s.settle.mockResolvedValue(undefined);s.log.mockResolvedValue(undefined)
 s.create.mockResolvedValue({content:[{type:'text',text:'Fixture answer'}],usage:{input_tokens:10,output_tokens:4}})
 s.rpc.mockReset();s.rpc.mockImplementation(async(name:string,{p_project_id}: {p_project_id:string|null})=>{
  expect(name).toBe('stop_state')
  if (p_project_id !== null) {
   expect(s.ids).toContain(p_project_id)
   return projectStop(false)
  }
  return {data:[{global_paused:false,project_requested:false,project_found:false,project_paused:null}],error:null}
 })
})
afterEach(()=>vi.unstubAllEnvs())
describe('collaborator paid answer respects global authority',()=>{
 it.each([
  ['paused',{data:[{global_paused:true}],error:null}],
  ['unavailable',{data:null,error:{message:'fixture unavailable'}}],
  ['malformed',{data:[{global_paused:'false'}],error:null}],
 ] as const)('refuses %s without provider construction',async(_name,reply)=>{
  s.rpc.mockResolvedValueOnce(projectStop(false)).mockResolvedValueOnce(reply)
  const response=await POST(req())
  expect(response.status).toBe(503)
  expect(s.reserve).toHaveBeenCalledTimes(1);expect(s.intent).toHaveBeenCalledTimes(1)
  expect(s.release).toHaveBeenCalledTimes(1);expect(s.settle).not.toHaveBeenCalled()
  expect(s.create).not.toHaveBeenCalled();expect(s.construct).not.toHaveBeenCalled()
 })
 it('permits one tool-free answer in clear state',async()=>{
  const response=await POST(req())
  expect(response.status).toBe(200);expect(await response.json()).toEqual({answer:'Fixture answer'})
  expect(s.create).toHaveBeenCalledTimes(1)
  expect(s.create.mock.calls[0][0].tools).toBeUndefined()
  expect(s.reserve).toHaveBeenCalledTimes(1);expect(s.settle).toHaveBeenCalledTimes(1);expect(s.release).not.toHaveBeenCalled()
 })
 it('omits metadata, runs and tasks of paused or unavailable projects from the paid answer',async()=>{
  s.ids=[PROJECT,OTHER_PROJECT,UNAVAILABLE_PROJECT]
  s.rows={
   projects:[
    {id:PROJECT,name:'Active project',slug:'active'},
    {id:OTHER_PROJECT,name:'Paused project',slug:'paused-project'},
    {id:UNAVAILABLE_PROJECT,name:'Unknown project',slug:'unknown-project'},
   ],
   runs:[{project_id:PROJECT,status:'active-run'},{project_id:OTHER_PROJECT,status:'paused-run'}],
   manager_tasks:[
    {project_id:PROJECT,title:'active-task',status:'pending'},
    {project_id:OTHER_PROJECT,title:'paused-task',status:'pending'},
    {project_id:UNAVAILABLE_PROJECT,title:'unknown-task',status:'pending'},
   ],
  }
  s.rpc.mockResolvedValueOnce(projectStop(false))
   .mockResolvedValueOnce(projectStop(true))
   .mockResolvedValueOnce({data:null,error:{message:'unavailable'}})
  expect((await POST(req())).status).toBe(200)
  const prompt = s.create.mock.calls[0][0].messages[0].content
  expect(prompt).toContain('Active project')
  expect(prompt).toContain('active-run')
  expect(prompt).toContain('active-task')
  expect(prompt).not.toContain(OTHER_PROJECT)
  expect(prompt).not.toContain(UNAVAILABLE_PROJECT)
  expect(prompt).not.toMatch(/paused-project|Paused project|paused-run|paused-task|unknown-project|Unknown project|unknown-task/)
  expect(s.rpc.mock.calls.map(([,args])=>args.p_project_id))
   .toEqual([PROJECT,OTHER_PROJECT,UNAVAILABLE_PROJECT,null,PROJECT])
  expect(s.reserve).toHaveBeenCalledTimes(1)
  expect(s.settle).toHaveBeenCalledTimes(1)
 })
 it('refuses before reserving spend when every snapshot project is paused',async()=>{
  s.rpc.mockResolvedValueOnce(projectStop(true))
  expect((await POST(req())).status).toBe(503)
  expect(s.reserve).not.toHaveBeenCalled()
  expect(s.construct).not.toHaveBeenCalled()
 })
 it.each([
  ['paused',projectStop(true)],
  ['unavailable',{data:null,error:{message:'unavailable'}}],
 ] as const)('rechecks a project that becomes %s after the global dispatch check',async(_name,reply)=>{
  s.rpc.mockResolvedValueOnce(projectStop(false))
   .mockResolvedValueOnce({data:[{global_paused:false}],error:null})
   .mockResolvedValueOnce(reply)
  expect((await POST(req())).status).toBe(503)
  expect(s.rpc.mock.calls.map(([,args])=>args.p_project_id)).toEqual([PROJECT,null,PROJECT])
  expect(s.reserve).toHaveBeenCalledTimes(1)
  expect(s.intent).toHaveBeenCalledTimes(1)
  expect(s.release).toHaveBeenCalledWith('fixture-res',{dispatchToken:expect.any(String)})
  expect(s.settle).not.toHaveBeenCalled()
  expect(s.construct).not.toHaveBeenCalled()
  expect(s.create).not.toHaveBeenCalled()
 })
 it('rejects a revoked collaborator and empty read scope before reservation',async()=>{
  s.role={active:false,role:'collaborator'}
  expect((await POST(req())).status).toBe(403)
  s.role={active:true,role:'collaborator'};s.ids=[]
  expect((await POST(req())).status).toBe(403)
  expect(s.reserve).not.toHaveBeenCalled();expect(s.create).not.toHaveBeenCalled()
 })
})
