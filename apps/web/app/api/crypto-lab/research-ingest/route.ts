import {createHash} from 'node:crypto'
import {NextRequest,NextResponse} from 'next/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {validateResearchSnapshot} from '@/lib/crypto-lab/research-contract.mjs'
export const runtime='nodejs'
export const dynamic='force-dynamic'
const maxBytes=90000
const json=(body:object,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
export async function POST(request:NextRequest){
 if(process.env.OMNIRA_CRYPTO_RESEARCH_INGEST_ENABLED!=='true')return json({error:'ingest_disabled'},503)
 const match=/^Bearer ([A-Za-z0-9_-]{43,96})$/.exec(request.headers.get('authorization')||'')
 if(!match)return json({error:'unauthorized'},401)
 const length=Number(request.headers.get('content-length')||0)
 if(!Number.isFinite(length)||length<0||length>maxBytes)return json({error:'payload_too_large'},413)
 let payload
 try {
  const reader=request.body?.getReader()
  if(!reader)return json({error:'invalid_snapshot'},400)
  let size=0; const chunks:Uint8Array[]=[]
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();return json({error:'payload_too_large'},413)}chunks.push(value)}}
  finally{reader.releaseLock()}
  payload=validateResearchSnapshot(JSON.parse(Buffer.concat(chunks).toString('utf8')),Date.now(),true)
 }catch{return json({error:'invalid_snapshot'},400)}
 try{
  const {data,error}=await (createAdminClient() as any).rpc('crypto_research_accept_snapshot',{p_token_sha256:createHash('sha256').update(match[1]).digest('hex'),p_generated_at:payload.asOf,p_payload:payload})
  if(error)return json({error:'storage_unavailable'},503)
  return data===true?json({accepted:true,asOf:payload.asOf},200):json({error:'not_accepted'},403)
 }catch{return json({error:'storage_unavailable'},503)}
}
export async function GET(){return json({error:'method_not_allowed'},405)}
