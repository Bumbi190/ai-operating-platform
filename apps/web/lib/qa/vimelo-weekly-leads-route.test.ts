import {beforeEach,describe,expect,it,vi} from 'vitest'
const m=vi.hoisted(()=>({getProject:vi.fn(),getUser:vi.fn(),maybeSingle:vi.fn(),select:vi.fn(),eq:vi.fn(),admin:vi.fn(),rpc:vi.fn()}))
vi.mock('server-only',()=>({}))
vi.mock('@/lib/project/get-project',()=>({getProjectBySlug:m.getProject}))
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>({auth:{getUser:m.getUser},from:()=>({select:m.select})})}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:m.admin}))
import {POST} from '@/app/api/vimelo/weekly-leads/route'
import {loadWeeklyLeads} from '@/lib/vimelo-sales/weekly-leads-server'
const projectId='bfe68a52-7ccf-4c8e-8304-2e0414b69e36',ownerId='11111111-2222-4333-8444-555555555555'
const body={action:'review',id:'11111111-2222-4333-8444-555555555556',reviewed:true,expectedVersion:1}
const post=(payload:unknown,origin='https://omnira.test')=>new Request('https://omnira.test/api/vimelo/weekly-leads',{method:'POST',headers:{origin,host:'omnira.test','Content-Type':'application/json'},body:JSON.stringify(payload)})
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv('VIMELO_WEEKLY_LEADS_ENABLED','true')
 m.getProject.mockResolvedValue({id:projectId,slug:'vimelo',executionPaused:true})
 m.getUser.mockResolvedValue({data:{user:{id:ownerId}},error:null})
 m.select.mockReturnValue({eq:m.eq});m.eq.mockReturnValue({eq:m.eq,maybeSingle:m.maybeSingle})
 m.maybeSingle.mockResolvedValue({data:{id:projectId,slug:'vimelo'},error:null})
 m.rpc.mockResolvedValue({data:{status:'saved'},error:null});m.admin.mockReturnValue({rpc:m.rpc})
})
describe('weekly lead gate and read/mutation',()=>{
 it('owner only before admin access, paused project still permits manual review bookkeeping',async()=>{
  m.maybeSingle.mockResolvedValueOnce({data:null,error:null})
  const denied=await POST(post(body));expect(denied.status).toBe(404);expect(m.admin).not.toHaveBeenCalled()
  const ok=await POST(post(body));expect(ok.status).toBe(200)
  expect(m.rpc).toHaveBeenCalledWith('vimelo_weekly_leads_review',{p_project:projectId,p_owner:ownerId,p_id:body.id,p_reviewed:true,p_expected:1})
 })
 it('rejects cross-origin, unknown fields, wrong project before any admin RPC',async()=>{
  expect((await POST(post(body,'https://evil.test'))).status).toBe(403)
  expect((await POST(post({...body,ownerId:'another'}))).status).toBe(422)
  m.getProject.mockResolvedValueOnce({id:'another',slug:'vimelo'})
  expect((await POST(post(body))).status).toBe(404)
  expect(m.admin).not.toHaveBeenCalled()
 })
 it('feature flag fail closed and malformed/read errors remain unavailable',async()=>{
  vi.stubEnv('VIMELO_WEEKLY_LEADS_ENABLED','false')
  expect((await loadWeeklyLeads())?.state).toBe('disabled')
  expect((await POST(post(body))).status).toBe(409);expect(m.admin).not.toHaveBeenCalled()
  vi.stubEnv('VIMELO_WEEKLY_LEADS_ENABLED','true')
  m.rpc.mockResolvedValueOnce({data:{},error:null})
  expect((await loadWeeklyLeads())?.state).toBe('unavailable')
  m.rpc.mockResolvedValueOnce({data:{weekStart:'2026-12-28',current:[],carryover:[],history:[],carryoverCount:0},error:null})
  expect(await loadWeeklyLeads()).toMatchObject({state:'ready',view:{current:[]}})
 })
 it('keeps new entries strictly manual and sends only bounded fields',async()=>{
  const lead={companyName:'Fiktivt bolag AB',orgnr:'559999-0008',sourceUrl:'https://fixture-company-5599990008.se/source',websiteUrl:'',industry:'fordon',observation:'Syntetisk lokal fixture',legalEntityConfirmed:true}
  m.rpc.mockResolvedValueOnce({data:{status:'added'},error:null})
  expect((await POST(post({action:'add',lead}))).status).toBe(201)
  expect(m.rpc).toHaveBeenCalledWith('vimelo_weekly_leads_add',{p_project:projectId,p_owner:ownerId,p_lead:{...lead,orgnr:'5599990008'}})
  expect((await POST(post({action:'add',lead:{...lead,email:'fake@example.com'}}))).status).toBe(422)
 })
})

it('records progress with actor from verified session and assignee limited to owner',async()=>{
 const progress={action:'progress',id:body.id,expectedVersion:2,status:'demo_prepared',note:'Fiktiv demo',nextAction:'Granska',assignee:'owner'}
 expect((await POST(post(progress))).status).toBe(200)
 expect(m.rpc).toHaveBeenCalledWith('vimelo_weekly_leads_progress',{p_project:projectId,p_owner:ownerId,p_id:body.id,p_expected:2,p_status:'demo_prepared',p_note:'Fiktiv demo',p_next_action:'Granska',p_assignee:'owner'})
 expect((await POST(post({...progress,assignee:'rodde'}))).status).toBe(422)
})
it('history requires verified owner and accepts only exact bounded lead+cursor',async()=>{
 const {GET}=await import('@/app/api/vimelo/weekly-leads/history/route')
 const req=(suffix:string)=>new Request('https://omnira.test/api/vimelo/weekly-leads/history?'+suffix)
 expect((await GET(req('id='+body.id+'&before=0'))).status).toBe(400)
 expect((await GET(req('id='+body.id+'&ownerId=foreign'))).status).toBe(400)
 m.maybeSingle.mockResolvedValueOnce({data:null,error:null})
 expect((await GET(req('id='+body.id))).status).toBe(404);expect(m.admin).not.toHaveBeenCalled()
 m.rpc.mockResolvedValueOnce({data:{leadId:body.id,events:[],nextBefore:null},error:null})
 expect((await GET(req('id='+body.id+'&before=21'))).status).toBe(200)
 expect(m.rpc).toHaveBeenCalledWith('vimelo_weekly_lead_events_read',{p_project:projectId,p_owner:ownerId,p_id:body.id,p_before:21})
})
