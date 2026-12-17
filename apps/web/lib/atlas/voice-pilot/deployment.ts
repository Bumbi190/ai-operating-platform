/** Server-owned release gates; never derived from URL/cookies. */
export function atlasLocalVoiceRequired() {
  // Any explicitly configured local mode fails closed, including a typo.
  return Boolean(process.env.ATLAS_LOCAL_VOICE_MODE)
}
export function atlasVoiceLiveEnabled() {
  return process.env.VERCEL_ENV === 'production' &&
    (atlasLocalVoiceRequired() ? process.env.ATLAS_LOCAL_VOICE_MODE === 'paired' : process.env.ATLAS_VOICE_STREAM_MODE === 'live')
}
export function atlasVoicePreviewEnabled() {
  return process.env.VERCEL_ENV === 'preview' || (process.env.VERCEL_ENV !== 'production' && process.env.NODE_ENV === 'development')
}
export function atlasVoiceConversationEnabled() {
  if (atlasLocalVoiceRequired()) {
    return atlasVoiceLiveEnabled() || (process.env.ATLAS_LOCAL_VOICE_MODE === 'local' &&
      process.env.NODE_ENV === 'development' && !process.env.VERCEL_ENV && !process.env.VERCEL)
  }
  return atlasVoiceLiveEnabled() || (atlasVoicePreviewEnabled() && process.env.ATLAS_VOICE_STREAM_MODE === 'pilot')
}
