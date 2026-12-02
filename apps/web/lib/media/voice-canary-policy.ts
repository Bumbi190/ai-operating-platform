export const VOICE_CANARY_RENDER_HOLD = 'voice_canary_hold'
const MINUTE = 60_000
const MAX_EXPIRY = 45 * MINUTE
const SCRIPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface VoiceCanaryReceipt {
  scriptId: string
  version: number
  expiresAt: string
}

export function readVoiceCanaryReceipt(raw: string | undefined): VoiceCanaryReceipt | null {
  if (!raw) return null
  try {
    const row = JSON.parse(raw) as Record<string, unknown> | null
    if (!row || Object.keys(row).sort().join(',') !== 'expiresAt,scriptId,version'
        || typeof row.scriptId !== 'string' || !SCRIPT_ID.test(row.scriptId)
        || typeof row.version !== 'number' || !Number.isSafeInteger(row.version) || row.version < 1
        || typeof row.expiresAt !== 'string' || new Date(row.expiresAt).toISOString() !== row.expiresAt) return null
    return { scriptId: row.scriptId, version: row.version, expiresAt: row.expiresAt }
  } catch {
    return null
  }
}

export function admitsVoiceCanary(
  receipt: VoiceCanaryReceipt | null,
  query: URLSearchParams,
  spendGate: boolean,
  now: number,
): receipt is VoiceCanaryReceipt {
  if (!receipt || !spendGate || query.getAll('voiceCanary').join(',') !== '1') return false
  const ids = query.getAll('scriptId')
  const ttl = Date.parse(receipt.expiresAt) - now
  return ids.length === 1 && ids[0] === receipt.scriptId && ttl > 0 && ttl <= MAX_EXPIRY
}

export function isFreshVoiceCanaryScript(generatedAt: string | null, now: number): boolean {
  const age = now - Date.parse(generatedAt ?? '')
  return age >= 10 * MINUTE && age < 6 * 60 * MINUTE
}
