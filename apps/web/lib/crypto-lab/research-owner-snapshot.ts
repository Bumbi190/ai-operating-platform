import 'server-only'
import type {createClient} from '@/lib/supabase/server'
import {validateResearchSnapshot,type ResearchSnapshot} from './research-contract.mjs'
export async function readResearchSnapshot(db:Awaited<ReturnType<typeof createClient>>,userId:string):Promise<ResearchSnapshot|null>{
 try{
  const {data,error}=await (db as any).from('crypto_research_snapshots').select('payload,generated_at').eq('owner_id',userId).maybeSingle()
  if(error||!data)return null
  const p=validateResearchSnapshot(data.payload)
  return Date.parse(p.asOf)===Date.parse(String(data.generated_at))?p:null
 }catch{return null}
}
