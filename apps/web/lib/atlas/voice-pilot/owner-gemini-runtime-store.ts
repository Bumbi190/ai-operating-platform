import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { usableFreeGrant, type RuntimeFreeConfig, type RuntimeFreeGrant } from './owner-gemini-runtime-free.mjs'

const table = 'atlas_gemini_free_trial_grants'
export async function readAtlasRuntimeFreeGrant(config:RuntimeFreeConfig):Promise<RuntimeFreeGrant|null> {
  const utc=new Date().toISOString()
  const {data,error}=await (createAdminClient() as any).from(table)
    .select('grant_id,user_id,expires_at,claimed_at').eq('user_id',config.owner)
    .is('claimed_at',null).gt('expires_at',utc).maybeSingle()
  return error ? null : usableFreeGrant(data,config.owner)
}
export async function claimAtlasRuntimeFreeGrant(grant:RuntimeFreeGrant):Promise<boolean> {
  const utc=new Date().toISOString()
  const {data,error}=await (createAdminClient() as any).from(table)
    .update({claimed_at:utc}).eq('grant_id',grant.id).eq('user_id',grant.userId)
    .is('claimed_at',null).gt('expires_at',utc).select('grant_id').maybeSingle()
  return !error&&data?.grant_id===grant.id
}
