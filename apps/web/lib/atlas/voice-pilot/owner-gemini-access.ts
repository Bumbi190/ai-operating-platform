import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { resolveAtlasVoiceAccess } from './access'
import { runtimeFreeConfig, runtimeAssistantConfig, runtimePaidDemoConfig } from './owner-gemini-runtime-free.mjs'
import { readAtlasRuntimeFreeGrant } from './owner-gemini-runtime-store'
import { ownerGeminiPreviewAllowed, ownerGeminiPreviewCandidate } from './owner-gemini-preview.mjs'

export async function resolveOwnerGeminiPreview(screenUserId?: string): Promise<boolean> {
  const freeSelected=process.env.VERCEL_ENV==='production'&&process.env.ATLAS_GEMINI_RUNTIME_FREE==='1'
  const paidSelected=process.env.VERCEL_ENV==='production'&&process.env.ATLAS_GEMINI_RUNTIME_PAID_DEMO==='1'
  const assist=runtimeAssistantConfig(process.env)
  if(process.env.ATLAS_GEMINI_RUNTIME_ASSIST!==undefined&&!assist)return false
  const paid=assist??runtimePaidDemoConfig(process.env)
  const config=paidSelected?paid:runtimeFreeConfig(process.env)
  if((freeSelected||paidSelected)&&!config)return false
  const ownerId=config?.owner??process.env.ATLAS_GEMINI_OWNER_USER_ID
  if(!ownerId||(!config&&!ownerGeminiPreviewCandidate(process.env,ownerId)))return false
  if(screenUserId!==undefined&&screenUserId!==ownerId)return false
  try {
    const operator = await resolveAtlasVoiceAccess({ expectedUserId: ownerId, strict: true })
    if (operator instanceof Response || operator.userId!==ownerId) return false
    const db = await createClient()
    const { data: membership, error } = await (db as any).from('omnira_organization_memberships')
      .select('role,revoked_at').eq('user_id',operator.userId).maybeSingle()
    if(error || membership?.role!=='owner' || membership?.revoked_at!==null)return false
    if(paid)return true
    if(config)return Boolean(await readAtlasRuntimeFreeGrant(config))
    return ownerGeminiPreviewAllowed(process.env,{userId:operator.userId,activeOwner:true,revoked:false})
  } catch {
    return false
  }
}
