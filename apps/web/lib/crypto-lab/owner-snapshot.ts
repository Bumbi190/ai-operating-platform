// RLS-bound read of the owner's personal Crypto Lab PAPER snapshot.
// No service-role key and no write operations are allowed in this module.
import 'server-only'
import {createClient} from '@/lib/supabase/server'
import {asCloudSnapshot, type CloudSnapshot} from './cloud-contract'

export async function readOwnerPaperSnapshot():Promise<CloudSnapshot|null>{
  const sessionDb=await createClient()
  const {data:{user},error:authError}=await sessionDb.auth.getUser()
  if(authError||!user)return null
  const {data,error}=await (sessionDb as any)
    .from('crypto_paper_snapshots')
    .select('payload,last_sequence,generated_at')
    .eq('owner_id',user.id)
    .maybeSingle()
  if(error){
    console.warn('[crypto-paper] owner read failed',String(error.code||'unknown'))
    return null
  }
  if(!data)return null
  const payload=asCloudSnapshot(data.payload)
  if(!payload||payload.runs!==data.last_sequence||
    Date.parse(payload.updatedAt)!==Date.parse(String(data.generated_at)))
    return null
  return payload
}
