import { createHash } from 'node:crypto'

export const VOICE_CANARY_RENDER_HOLD = 'voice_canary_hold'
const MINUTE = 60_000
const MAX_EXPIRY = 45 * MINUTE
const SCRIPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface VoiceCanaryReceipt {
  scriptId: string
  version: number
  expiresAt: string
  contentSha256: string
}

export function readVoiceCanaryReceipt(raw: string | undefined): VoiceCanaryReceipt | null {
  if (!raw) return null
  try {
    const row = JSON.parse(raw) as Record<string, unknown> | null
    if (!row || Object.keys(row).sort().join(',') !== 'contentSha256,expiresAt,scriptId,version'
        || typeof row.scriptId !== 'string' || !SCRIPT_ID.test(row.scriptId)
        || typeof row.version !== 'number' || !Number.isSafeInteger(row.version) || row.version < 1
        || typeof row.contentSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(row.contentSha256)
        || typeof row.expiresAt !== 'string' || new Date(row.expiresAt).toISOString() !== row.expiresAt) return null
    return { scriptId: row.scriptId, version: row.version, expiresAt: row.expiresAt, contentSha256: row.contentSha256 }
  } catch {
    return null
  }
}

/** Owner receipt is bound to the exact text submitted to the media providers. */
export function voiceCanaryContentSha256(hook: string, script: string): string {
  return createHash('sha256').update(JSON.stringify([hook, script]), 'utf8').digest('hex')
}

export function isActiveVoiceCanaryReceipt(receipt: VoiceCanaryReceipt | null, now: number): receipt is VoiceCanaryReceipt {
  if (!receipt) return false
  const ttl = Date.parse(receipt.expiresAt) - now
  return ttl > 0 && ttl <= MAX_EXPIRY
}

export function admitsVoiceCanary(
  receipt: VoiceCanaryReceipt | null,
  query: URLSearchParams,
  spendGate: boolean,
  now: number,
): receipt is VoiceCanaryReceipt {
  if (!isActiveVoiceCanaryReceipt(receipt, now) || !spendGate || query.getAll('voiceCanary').join(',') !== '1') return false
  const ids = query.getAll('scriptId')
  return ids.length === 1 && ids[0] === receipt.scriptId
}

export function isFreshVoiceCanaryScript(generatedAt: string | null, now: number): boolean {
  const age = now - Date.parse(generatedAt ?? '')
  return age >= 10 * MINUTE && age < 6 * 60 * MINUTE
}
