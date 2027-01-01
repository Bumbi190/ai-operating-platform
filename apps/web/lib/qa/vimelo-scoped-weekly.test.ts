import {beforeEach,describe,expect,it,vi} from 'vitest'
import {createHash} from 'node:crypto'
const f=vi.hoisted(()=>({rpc:vi.fn()}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>({rpc:f.rpc})}))
import {POST as mutate} from '@/app/api/vimelo-workspace/weekly-leads/route'
import {POST as history} from '@/app/api/vimelo-workspace/weekly-leads/history/route'
import {scopedWeeklyView} from '@/lib/vimelo-sales/scoped-weekly-server'
const token='a'.repeat(43), id='11111111-1111-4111-8111-111111111111',hash=createHash('sha256').update(token).digest('hex')
const review={action:'review',id,reviewed:true,expectedVersion:2}
const req=(body:unknown,origin='https://app.omniraos.se',cookie=true)=>new Request('https://app.omniraos.se/api/vimelo-workspace/weekly-leads',{method:'POST',headers:{origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin',...(cookie?{cookie:'__Host-vimelo-workspace='+token}:{})},body:JSON.stringify(body)})
beforeEach(()=>{f.rpc.mockReset();process.env.OMNIRA_VIMELO_SCOPED_ACCESS_ENABLED='true';process.env.VIMELO_WEEKLY_LEADS_ENABLED='true'})
describe('dedicated guest worklist scope',()=>{
 it('passes only digest and approved fields to transaction-locked RPC',async()=>{
  f.rpc.mockResolvedValue({data:{status:'saved'},error:null})
  const r=await mutate(req(review))
  expect(r.status).toBe(200)
  expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_weekly_review',{p_session_hash:hash,p_id:id,p_expected:2,p_reviewed:true})
  expect(r.headers.get('Cache-Control')).toBe('private, no-store')
 })
 it('rejects owner impersonation, project injection, add, cross-origin and missing cookie before database',async()=>{
  for(const body of [{...review,ownerId:id},{...review,projectId:id},{action:'add',lead:{}},{...review,actorId:id}])expect((await mutate(req(body))).status).toBe(400)
  expect((await mutate(req(review,'https://evil.example'))).status).toBe(403)
  expect((await mutate(req(review,'https://app.omniraos.se',false))).status).toBe(403)
  expect(f.rpc).not.toHaveBeenCalled()
 })
 it('never retries owner routes on revoked or unavailable session',async()=>{
  f.rpc.mockResolvedValue({data:{ok:false},error:null})
  expect((await mutate(req(review))).status).toBe(404)
  expect((await history(req({id,before:null}))).status).toBe(404)
  expect((await scopedWeeklyView(token)).state).toBe('unavailable')
  expect(f.rpc.mock.calls.map(x=>x[0])).toEqual(['vimelo_scope_weekly_review','vimelo_scope_weekly_events','vimelo_scope_weekly_read'])
 })
 it('checks flag and explicit role enum',async()=>{
  process.env.VIMELO_WEEKLY_LEADS_ENABLED='false'
  expect((await mutate(req(review))).status).toBe(503);expect(f.rpc).not.toHaveBeenCalled()
  process.env.VIMELO_WEEKLY_LEADS_ENABLED='true'
  const a={action:'progress',id,expectedVersion:2,status:'research',note:'Fiktiv notering',nextAction:'Granska',assignee:'collaborator'}
  f.rpc.mockResolvedValue({data:{status:'saved'},error:null})
  expect((await mutate(req(a))).status).toBe(200)
  expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_weekly_progress',{p_session_hash:hash,p_id:id,p_expected:2,p_status:'research',p_note:'Fiktiv notering',p_next_action:'Granska',p_assignee:'collaborator'})
  expect((await mutate(req({...a,assignee:'random'}))).status).toBe(400)
 })
 it('reads paginated history without arbitrary selectors and exposes no secret ids',async()=>{
  f.rpc.mockResolvedValue({data:{ok:true,history:{leadId:id,events:[{version:2,occurredAt:'2027-01-01T10:00:00Z',actorRole:'scoped_member',kind:'progress',status:'research',reviewed:false,note:'Fiktivt steg',nextAction:'',assignee:'collaborator'}],nextBefore:null}},error:null})
  const r=await history(req({id,before:3}));expect(r.status).toBe(200)
  expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_weekly_events',{p_session_hash:hash,p_id:id,p_before:3})
  expect((await r.json()).events[0].actorRole).toBe('scoped_member')
  expect((await history(req({id,before:3,memberId:id}))).status).toBe(400)
 })
})
