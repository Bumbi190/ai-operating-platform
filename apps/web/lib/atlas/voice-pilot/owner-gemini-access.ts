import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { resolveAtlasVoiceAccess } from './access'
import { ownerGeminiPreviewAllowed, ownerGeminiPreviewCandidate } from './owner-gemini-preview.mjs'

export async function resolveOwnerGeminiPreview(screenUserId?: string): Promise<boolean> {
  const ownerId = process.env.ATLAS_GEMINI_OWNER_USER_ID
  if (!ownerGeminiPreviewCandidate(process.env, ownerId)) return false
  if (screenUserId !== undefined && !ownerGeminiPreviewCandidate(process.env, screenUserId)) return false
  try {
    const operator = await resolveAtlasVoiceAccess({ expectedUserId: ownerId, strict: true })
    if (operator instanceof Response || !ownerGeminiPreviewCandidate(process.env, operator.userId)) return false
    const db = await createClient()
    const { data: membership, error } = await (db as any).from('omnira_organization_memberships')
      .select('role,revoked_at').eq('user_id',operator.userId).maybeSingle()
    return !error && ownerGeminiPreviewAllowed(process.env, {
      userId: operator.userId, activeOwner: membership?.role === 'owner', revoked: membership?.revoked_at !== null,
    })
  } catch {
    return false
  }
}
