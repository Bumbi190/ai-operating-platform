#!/usr/bin/env node
// Optional read-only publisher of local PAPER summary to Omnira.
// The original scheduler does not import this module. No trading capability.
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {STATE_DIR} from '../config.mjs'
import {loadState} from '../storage.mjs'
import {serializePaperSnapshot} from './serialize.mjs'

const TOKEN_FILE=path.join(STATE_DIR,'ingest-token-v1.txt')
const API_PATH='/api/crypto-lab/ingest'
const ALLOWED_HOSTS=new Set(['omniraos.se','www.omniraos.se','app.omniraos.se'])

export function validateEndpoint(value){
  const u=new URL(value)
  if(u.protocol!=='https:' || u.username || u.password ||
    !ALLOWED_HOSTS.has(u.hostname)||u.pathname!==API_PATH||
    u.search||u.hash||u.port)throw new Error('UNTRUSTED_OMNIRA_SYNC_ENDPOINT')
  return u.href
}
export async function syncOnce({
  state,token,endpoint,fetcher=fetch,
}){
  const url=validateEndpoint(endpoint)
  if(typeof token!=='string'|| !/^[A-Za-z0-9_-]{43,96}$/.test(token))
    throw new Error('INVALID_UPLOAD_TOKEN')
  const payload=serializePaperSnapshot(state)
  const response=await fetcher(url,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(20_000),
    headers:{
      Authorization:'Bearer '+token,
      'Content-Type':'application/json',
      Accept:'application/json',
      'Cache-Control':'no-store',
    },
    body:JSON.stringify({sequence:state.runs,generatedAt:state.updatedAt,payload}),
  })
  if(response.status!==200)throw new Error('PAPER_SYNC_HTTP_'+response.status)
  const receipt=await response.json()
  if(receipt?.accepted!==true||receipt?.sequence!==state.runs)
    throw new Error('PAPER_SYNC_RECEIPT_INVALID')
  return {accepted:true,sequence:state.runs,at:state.updatedAt}
}
async function main(){
  const state=await loadState()
  if(!state)throw new Error('PAPER_LEDGER_MISSING')
  const payload=serializePaperSnapshot(state)
  if(process.argv.includes('--dry-run')){
    console.log(JSON.stringify({mode:payload.mode,result:'SYNC_DRY_RUN',
      sequence:state.runs,bytes:Buffer.byteLength(JSON.stringify(payload)),
      sampleCount:payload.equitySamples.length,agents:Object.keys(payload.agents),
      journalVerified:true},null,2))
    return
  }
  const endpoint=process.env.OMNIRA_CRYPTO_SYNC_URL
  if(!endpoint){
    console.log('PAPER_SYNC_NOT_CONFIGURED (no remote upload attempted)')
    return
  }
  const token=(await readFile(TOKEN_FILE,'utf8')).trim()
  const receipt=await syncOnce({state,token,endpoint})
  console.log(JSON.stringify({result:'PAPER_SUMMARY_SYNCED',
    sequence:receipt.sequence,at:receipt.at}))
}
const direct=process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)
if(direct)main().catch(error=>{
  // Never emit any credential, request headers, payload or full URL in logs.
  const allowedMessage=String(error?.message||'UNKNOWN_ERROR')
  console.error(JSON.stringify({result:'PAPER_SYNC_FAILED_CLOSED',
    error:allowedMessage.slice(0,120)}))
  process.exitCode=1
})
