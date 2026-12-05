import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest'
import {NextRequest} from 'next/server'

const rpc=vi.hoisted(()=>vi.fn())
vi.mock('@/lib/supabase/admin',()=>({
  createAdminClient:()=>({rpc}),
}))
vi.mock('@/lib/crypto-lab/cloud-contract',()=>({
  validateCloudSubmission:(body:unknown)=>body,
}))
import {POST,GET} from '../../app/api/crypto-lab/ingest/route'

const token='a'.repeat(43)
const url='https://omniraos.se/api/crypto-lab/ingest'
function request(body:unknown,authorization='Bearer '+token){
  return new NextRequest(url,{method:'POST',headers:{
    Authorization:authorization,'Content-Type':'application/json',
  },body:typeof body==='string'?body:JSON.stringify(body)})
}
const payload=()=>({
  sequence:517,generatedAt:'2026-12-05T11:00:00.000Z',
  payload:{mode:'PAPER_ONLY',runs:517,updatedAt:'2026-12-05T11:00:00.000Z'},
})
beforeEach(()=>{rpc.mockReset();vi.stubEnv('OMNIRA_CRYPTO_CLOUD_INGEST_ENABLED','true')})
afterEach(()=>{vi.unstubAllEnvs()})
describe('Crypto Lab authenticated PAPER ingestion',()=>{
  it('is disabled by default regardless of credentials',async()=>{
    vi.stubEnv('OMNIRA_CRYPTO_CLOUD_INGEST_ENABLED','false')
    const result=await POST(request(payload()))
    expect(result.status).toBe(503)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('requires a strong device bearer even when enabled',async()=>{
    const result=await POST(request(payload(),'Bearer bad'))
    expect(result.status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('rejects malformed or oversized submissions before database access',async()=>{
    const malformed=await POST(request('this is not json'))
    expect(malformed.status).toBe(400)
    const huge=await POST(request({big:'x'.repeat(95_000)}))
    expect(huge.status).toBe(413)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('uses only service-role RPC and validates result',async()=>{
    rpc.mockResolvedValueOnce({data:true,error:null})
    const response=await POST(request(payload()))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({accepted:true,sequence:517})
    expect(rpc).toHaveBeenCalledOnce()
    const [name,args]=rpc.mock.calls[0]
    expect(name).toBe('crypto_paper_accept_snapshot')
    expect(args.p_sequence).toBe(517)
    expect(args.p_token_sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(args.p_token_sha256).not.toContain(token)
  })
  it('never confirms a failed RPC and has no GET endpoint',async()=>{
    rpc.mockResolvedValueOnce({data:false,error:null})
    expect((await POST(request(payload()))).status).toBe(403)
    expect((await GET()).status).toBe(405)
  })
})
