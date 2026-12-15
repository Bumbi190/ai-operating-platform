import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { usableFreeGrant, type RuntimeFreeConfig, type RuntimeFreeGrant, type RuntimePaidDemoConfig } from './owner-gemini-runtime-free.mjs'

export async function admitAtlasRuntimePaidDemo(config:RuntimePaidDemoConfig):Promise<number|null>{
  const {data,error}=await (createAdminClient() as any).rpc('admit_atlas_gemini_paid_demo',{
    p_owner:config.owner,p_start:new Date(config.start).toISOString(),p_end:new Date(config.until).toISOString(),
  })
  const deadline=typeof data==='string'?Date.parse(data):NaN
  return !error&&Number.isFinite(deadline)?deadline:null
}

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

// Read-only UX check. The atomic admission RPC remains authoritative at socket start.
export async function paidDemoAvailability(config: RuntimePaidDemoConfig, now = Date.now()) {
  if (now < config.start || now >= config.until) return 'unavailable'
  try {
    const db = createAdminClient() as any
    const base = () => db.from(table).select('claimed_at',{ count: 'exact', head: true }).eq('user_id',config.owner)
    const [window, recent, reserved] = await Promise.all([
      base().gte('claimed_at',new Date(config.start).toISOString()).lt('claimed_at',new Date(config.until).toISOString()),
      base().gt('claimed_at',new Date(now - 60000).toISOString()),
      base().is('claimed_at',null).gt('expires_at',new Date(now).toISOString()),
    ])
    if ([window,recent,reserved].some(r=>r.error || !Number.isInteger(r.count))) return 'unavailable'
    if (window.count >= 6) return 'exhausted'
    if (recent.count || reserved.count) return 'busy'
    return 'available'
  } catch {
    return 'unavailable'
  }
}
