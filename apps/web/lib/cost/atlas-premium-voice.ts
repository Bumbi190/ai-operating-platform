import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSpendGateEnforced } from './spend-gate-flag'

export const ATLAS_PREMIUM_OPERATION = 'Atlas premium speech v1'
export const ATLAS_PREMIUM_MAX_SEK = 50
export function isAtlasSannaPlaybackPinned() {
  return process.env.ATLAS_PREMIUM_VOICE_PIN === 'sanna'
}
export function isAtlasPremiumSpend(provider: string, operation: string) {
  return provider === 'elevenlabs' && operation === ATLAS_PREMIUM_OPERATION
}
/** This is a readiness check only. The canonical SQL reserve makes the atomic decision. */
export async function atlasPremiumVoiceBudget(): Promise<number | null> {
  // The explicitly pinned output still uses the dedicated atomic cap.
  // withGovernedSpend refuses every advisory override for this operation, so
  // switching Atlas speech on never needs a platform-wide H1 flag change.
  if (process.env.ATLAS_PREMIUM_VOICE_ENABLED !== '1' ||
      (!isSpendGateEnforced() && !isAtlasSannaPlaybackPinned())) return null
  try {
    const db = createAdminClient() as any
    const { data, error } = await db.rpc('atlas_premium_voice_budget_v1')
    if (error || (typeof data !== 'number' && typeof data !== 'string')) return null
    const cap = Number(data)
    return Number.isFinite(cap) && cap > 0 && cap <= ATLAS_PREMIUM_MAX_SEK ? cap : null
  } catch { return null }
}
