/** Native Swedish candidates discovered with ElevenLabs voice search, 2026-10-16. */
export const ATLAS_SWEDISH_VOICES = {
  anders: { id: 'DSL3PSQNPbkOavwmnYl1', label: 'Anders · varm rikssvenska' },
  peter: { id: 'oJEeOXECH9V31Oci9WHK', label: 'Peter · naturlig skånska' },
} as const
/**
 * Dormant alias: the key carries no provider ID. Whether it is selectable is a
 * server-only decision (see nova-voice.ts); the client only learns the label.
 */
export const ATLAS_NOVA_VOICE = { key: 'nova', label: 'Nova (Agent Office)' } as const
export const ATLAS_LOCAL_VOICES = {
  cillian: { label: 'Ekonomi · Atlas (lokal Cillian)' },
  silent: { label: 'Tyst · endast text' },
} as const
export function isLocalAtlasVoice(value: unknown): value is keyof typeof ATLAS_LOCAL_VOICES {
  return typeof value === 'string' && Object.hasOwn(ATLAS_LOCAL_VOICES, value)
}
export const ATLAS_PINNED_SANNA_PLAYBACK = 'premium-sanna' as const
export const ATLAS_PINNED_ANDERS_PLAYBACK = 'premium-anders' as const
export type AtlasPinnedPlaybackVoice = typeof ATLAS_PINNED_SANNA_PLAYBACK | typeof ATLAS_PINNED_ANDERS_PLAYBACK

export function isAtlasPinnedPlaybackVoice(value: unknown): value is AtlasPinnedPlaybackVoice {
  return value === ATLAS_PINNED_SANNA_PLAYBACK || value === ATLAS_PINNED_ANDERS_PLAYBACK
}

export function atlasPinnedPlaybackName(voice: AtlasPinnedPlaybackVoice) {
  return voice === ATLAS_PINNED_ANDERS_PLAYBACK ? 'Anders' : 'Sanna'
}
export const ATLAS_PREMIUM_VOICES = {
  [ATLAS_PINNED_SANNA_PLAYBACK]: { base: 'nova', label: 'Sanna · svensk (ElevenLabs)' },
  'premium-anders': { base: 'anders', label: 'Premium · Anders (ElevenLabs)' },
  'premium-peter': { base: 'peter', label: 'Premium · Peter (ElevenLabs)' },
} as const
export function isPremiumAtlasVoice(value: unknown): value is keyof typeof ATLAS_PREMIUM_VOICES {
  return typeof value === 'string' && Object.hasOwn(ATLAS_PREMIUM_VOICES, value)
}
export type AtlasSwedishVoice = keyof typeof ATLAS_SWEDISH_VOICES | typeof ATLAS_NOVA_VOICE.key | keyof typeof ATLAS_LOCAL_VOICES | keyof typeof ATLAS_PREMIUM_VOICES
export function isAtlasSwedishVoice(value: unknown): value is AtlasSwedishVoice {
  return typeof value === 'string' && (Object.hasOwn(ATLAS_SWEDISH_VOICES, value) || value === ATLAS_NOVA_VOICE.key || isLocalAtlasVoice(value) || isPremiumAtlasVoice(value))
}
export function atlasVoiceLabel(voice: AtlasSwedishVoice): string {
  if (isPremiumAtlasVoice(voice)) return ATLAS_PREMIUM_VOICES[voice].label
  if (isLocalAtlasVoice(voice)) return ATLAS_LOCAL_VOICES[voice].label
  return voice === ATLAS_NOVA_VOICE.key ? ATLAS_NOVA_VOICE.label : ATLAS_SWEDISH_VOICES[voice].label
}
/** Adult Nova is the preferred operator voice only when the server actually authorises it. */
export function preferredAtlasVoice<T extends { key: AtlasSwedishVoice }>(available: readonly T[]): AtlasSwedishVoice {
  return available.some(v => v.key === ATLAS_PINNED_SANNA_PLAYBACK) ? ATLAS_PINNED_SANNA_PLAYBACK
    : available.some(v => v.key === 'cillian') ? 'cillian'
    : available.some(v => v.key === 'silent') ? 'silent'
    : available.some(v => v.key === 'nova') ? 'nova'
    : available.some(v => v.key === 'anders') ? 'anders'
    : available.find(v => !isPremiumAtlasVoice(v.key))?.key ?? 'anders'
}
/** Anders and Peter keep the proven low-latency path. Only the gated Nova option uses v4. */
export const ATLAS_ELEVEN_MODEL = 'eleven_flash_v2_5' as const
export const ATLAS_NOVA_ELEVEN_MODEL = 'eleven_v4' as const
