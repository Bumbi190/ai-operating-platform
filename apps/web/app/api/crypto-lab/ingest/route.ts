/**
 * Bearer-gated upload of the bounded Crypto Lab PAPER snapshot.
 * No cookies, trades, wallet keys, exchange credentials, order APIs or funds.
 * Authenticated owners can read results via RLS, not write them here.
 */
import {createHash} from 'node:crypto'
import {NextRequest, NextResponse} from 'next/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {validateCloudSubmission} from '@/lib/crypto-lab/cloud-contract'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const maxBytes=90_000
const responseHeaders={
  'Cache-Control':'no-store, private',
  'X-Content-Type-Options':'nosniff',
}
function json(body:Record<string,unknown>,status:number){
  return NextResponse.json(body,{status,headers:responseHeaders})
}
export async function POST(request:NextRequest){
  if(process.env.OMNIRA_CRYPTO_CLOUD_INGEST_ENABLED!=='true')
    return json({error:'ingest_disabled'},503)
  const authorization=request.headers.get('authorization')||''
  const match=/^Bearer ([A-Za-z0-9_-]{43,96})$/.exec(authorization)
  if(!match)return json({error:'unauthorized'},401)
  const length=Number(request.headers.get('content-length')||0)
  if(!Number.isFinite(length)||length>maxBytes+2_000)
    return json({error:'payload_too_large'},413)

  let submission
  try{
    const body=await request.text()
    if(Buffer.byteLength(body,'utf8')>maxBytes+2_000)
      return json({error:'payload_too_large'},413)
    submission=validateCloudSubmission(JSON.parse(body))
  }catch{
    return json({error:'invalid_paper_snapshot'},400)
  }
  const tokenHash=createHash('sha256').update(match[1],'utf8').digest('hex')
  try{
    const db=createAdminClient()
    const {data,error}=await (db as any).rpc('crypto_paper_accept_snapshot',{
      p_token_sha256:tokenHash,
      p_sequence:submission.sequence,
      p_generated_at:submission.generatedAt,
      p_payload:submission.payload,
    })
    if(error){
      console.error('[crypto-paper] ingest database error',String(error.code||'unknown'))
      return json({error:'storage_unavailable'},503)
    }
    if(data!==true)return json({error:'not_accepted'},403)
    return json({accepted:true,sequence:submission.sequence},200)
  }catch{
    return json({error:'storage_unavailable'},503)
  }
}
export async function GET(){
  return json({error:'method_not_allowed'},405)
}
