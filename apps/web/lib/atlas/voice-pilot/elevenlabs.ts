import 'server-only'
import { listStandardVoiceIds, streamAtlasSwedishVoice } from '@/lib/media/elevenlabs'
import { resolveNovaVoiceId } from './nova-voice'
import { ATLAS_NOVA_VOICE, ATLAS_NOVA_ELEVEN_MODEL, ATLAS_SWEDISH_VOICES, isAtlasSwedishVoice, isLocalAtlasVoice, isPremiumAtlasVoice, type AtlasSwedishVoice } from './voices'

/** Server-owned voice selection; all provider I/O stays in the sanctioned adapter. */
export async function availableSwedishVoices(signal: AbortSignal): Promise<AtlasSwedishVoice[]> {
  const base = Object.keys(ATLAS_SWEDISH_VOICES) as (keyof typeof ATLAS_SWEDISH_VOICES)[]
  const novaId = resolveNovaVoiceId()
  const ids = await listStandardVoiceIds([...base.map(key => ATLAS_SWEDISH_VOICES[key].id), ...(novaId ? [novaId] : [])], signal)
  const found: AtlasSwedishVoice[] = base.filter(key => ids.includes(ATLAS_SWEDISH_VOICES[key].id))
  // Nova is listed last so Anders stays the default, and only when the provider confirms it.
  if (novaId && ids.includes(novaId)) found.push(ATLAS_NOVA_VOICE.key)
  return found
}
// Separate from the Agent Office voice flag. This is the exact Swedish voice
// André previously reviewed in Eleven v4 (PR #555), for Atlas call TTS only.
const ATLAS_SANNA_CONVERSATIONAL_ID = '4xkUqaR9MYOJHoaC1Nak'

export async function streamPinnedAtlasSanna(
  ctx: Parameters<typeof streamAtlasSwedishVoice>[0], text: string, signal: AbortSignal,
): Promise<Response> {
  return streamAtlasSwedishVoice(ctx, text, ATLAS_SANNA_CONVERSATIONAL_ID, signal, { modelId: ATLAS_NOVA_ELEVEN_MODEL })
}

export async function streamSwedishSpeech(
  ctx: Parameters<typeof streamAtlasSwedishVoice>[0], text: string, voice: AtlasSwedishVoice, signal: AbortSignal,
): Promise<Response> {
  if (!isAtlasSwedishVoice(voice) || isLocalAtlasVoice(voice) || isPremiumAtlasVoice(voice)) throw new Error('unsupported_voice')
  if (voice === ATLAS_NOVA_VOICE.key) {
    // Fail closed before any lookup or paid call unless the owner approved a configured ID.
    const novaId = resolveNovaVoiceId()
    if (!novaId) throw new Error('voice_not_approved')
    // The owner approved the v4 sample; Flash sounded wrong with this voice.
    // Never silently downgrade Nova to Flash if v4 is unavailable.
    return streamAtlasSwedishVoice(ctx, text, novaId, signal, { modelId: ATLAS_NOVA_ELEVEN_MODEL })
  }
  return streamAtlasSwedishVoice(ctx, text, ATLAS_SWEDISH_VOICES[voice].id, signal)
}
