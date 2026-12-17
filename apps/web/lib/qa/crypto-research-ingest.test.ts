import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest'
import {NextRequest} from 'next/server'
const mock=vi.hoisted(()=>({rpc:vi.fn(),validate:vi.fn()}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>({rpc:mock.rpc})}))
vi.mock('@/lib/crypto-lab/research-contract.mjs',()=>({validateResearchSnapshot:mock.validate}))
import {POST,GET} from '../../app/api/crypto-lab/research-ingest/route'
const req=(body='{}',token?:string)=>new NextRequest('https://omniraos.se/api/crypto-lab/research-ingest',{method:'POST',body,headers:token?{authorization:'Bearer '+token}:{}})
describe('private research ingestion boundary',()=>{
 beforeEach(()=>{vi.stubEnv('OMNIRA_CRYPTO_RESEARCH_INGEST_ENABLED','true');mock.rpc.mockReset();mock.validate.mockReset()})
 afterEach(()=>vi.unstubAllEnvs())
 it('defaults to no mutation if disabled',async()=>{vi.stubEnv('OMNIRA_CRYPTO_RESEARCH_INGEST_ENABLED','false');expect((await POST(req())).status).toBe(503);expect(mock.rpc).not.toHaveBeenCalled()})
 it('needs a dedicated bearer and rejects GET',async()=>{expect((await POST(req())).status).toBe(401);expect((await GET()).status).toBe(405);expect(mock.rpc).not.toHaveBeenCalled()})
 it('rejects invalid snapshots before storage',async()=>{mock.validate.mockImplementation(()=>{throw Error('invalid')});expect((await POST(req('{}','a'.repeat(43)))).status).toBe(400);expect(mock.rpc).not.toHaveBeenCalled()})
 it('rejects excessive streaming bodies before validation',async()=>{expect((await POST(req('x'.repeat(90001),'a'.repeat(43)))).status).toBe(413);expect(mock.validate).not.toHaveBeenCalled()})
 it('only submits hash, cutoff and validated payload, never caller owner id',async()=>{
   const p={asOf:'2026-12-15T13:54:42.243Z',mode:'PAPER_ONLY'}
   mock.validate.mockReturnValue(p);mock.rpc.mockResolvedValue({data:true,error:null})
   const result=await POST(req('{"owner_id":"foreign"}','a'.repeat(43)))
   expect(result.status).toBe(200)
   expect(mock.rpc).toHaveBeenCalledWith('crypto_research_accept_snapshot',{p_token_sha256:expect.stringMatching(/^[a-f0-9]{64}$/),p_generated_at:p.asOf,p_payload:p})
 })
 it('does not report success when storage refuses',async()=>{mock.validate.mockReturnValue({asOf:'2026-12-15T13:54:42.243Z'});mock.rpc.mockResolvedValue({data:false,error:null});expect((await POST(req('{}','a'.repeat(43)))).status).toBe(403)})
})
