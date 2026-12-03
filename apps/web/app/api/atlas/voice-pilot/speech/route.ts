import { guardAtlasVoiceAccess } from '@/lib/atlas/voice-pilot/access'
import { availableSwedishVoices, streamPinnedAtlasSanna, streamSwedishSpeech } from '@/lib/atlas/voice-pilot/elevenlabs'
import { atlasVoiceLabel, isAtlasSwedishVoice, isLocalAtlasVoice, isPremiumAtlasVoice, ATLAS_PREMIUM_VOICES, ATLAS_PINNED_SANNA_PLAYBACK, type AtlasSwedishVoice } from '@/lib/atlas/voice-pilot/voices'
import { PLATFORM_COMPAT_PROJECT } from '@/lib/cost/governed-spend'
import { atlasPremiumVoiceBudget, ATLAS_PREMIUM_OPERATION, isAtlasSannaPlaybackPinned } from '@/lib/cost/atlas-premium-voice'
import { GLOBAL_ONLY } from '@/lib/governance/execution-stop'
import { transcribeAtlasSwedishPcm } from '@/lib/media/elevenlabs'
import { PCM_MAX_BYTES } from '@/lib/atlas/voice-pilot/pcm'
import { localVoicePilotRequested, browserVoicePilotEnabled, localVoiceConfig, localVoiceReady, localVoiceUnavailable, localSpeech, localTranscription, LOCAL_PCM_MAX } from '@/lib/atlas/voice-pilot/local-voice'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
export async function GET(request: Request) {
  const denial = await guardAtlasVoiceAccess(); if (denial) return denial
  if (localVoicePilotRequested()) {
    const pairingRequired = browserVoicePilotEnabled(request)
    if (!pairingRequired && !localVoiceConfig(request)) return localVoiceUnavailable()
    const ready = pairingRequired ? false : await localVoiceReady(request)
    const cap = await atlasPremiumVoiceBudget()
    if (isAtlasSannaPlaybackPinned()) {
      const keys = cap === null ? [] : [ATLAS_PINNED_SANNA_PLAYBACK]
      return Response.json({
        localOnly: true, localReady: ready, pairingRequired, premiumCapSek: cap,
        pinnedVoice: ATLAS_PINNED_SANNA_PLAYBACK,
        voices: keys.map(key => ({ key, label: atlasVoiceLabel(key) })),
      }, { headers: { 'Cache-Control': 'no-store' } })
    }
    const keys: AtlasSwedishVoice[] = ['cillian', 'silent']
    if (cap !== null) keys.push('premium-anders', 'premium-peter')
    return Response.json({ localOnly: true, localReady: ready, pairingRequired, premiumCapSek: cap, voices: keys.map(key => ({ key, label: atlasVoiceLabel(key) })) }, { headers: { 'Cache-Control': 'no-store' } })
  }
  try {
    const voices = await availableSwedishVoices(request.signal)
    return Response.json({ voices: voices.map(key => ({ key, label: atlasVoiceLabel(key) })) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch { return Response.json({ error: 'Svenska röster kunde inte hämtas just nu.' }, { status: 503 }) }
}
export async function POST(request: Request) {
  const startedAt = Date.now()
  // Numeric timing only: never log prompts, transcripts, PCM, credentials or provider errors.
  const measure = (stage: 'transcription' | 'speech_headers', outcome: 'ok' | 'failed', units: { audioMs?: number; characters?: number }) => {
    const elapsedMs = Date.now() - startedAt
    const hint = request.headers.get('x-atlas-voice-end')
    const endReason = hint === 'pause' || hint === 'manual' || hint === 'limit' ? hint : 'unknown'
    console.info('[atlas-voice-trial]', { stage, outcome, elapsedMs, ...units, ...(stage === 'transcription' ? { endReason } : {}) })
    return elapsedMs
  }
  const denial = await guardAtlasVoiceAccess(); if (denial) return denial
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Ogiltigt ursprung.' }, { status: 403 })
  const localOnly = localVoicePilotRequested()
  const pairedBrowser = browserVoicePilotEnabled(request)
  if (localOnly && !pairedBrowser && !localVoiceConfig(request)) return localVoiceUnavailable()
  const audio = request.headers.get('content-type')?.split(';')[0].trim() === 'audio/pcm'
  let bytes: Uint8Array
  try {
    // Bound actual bytes, not a caller-controlled Content-Length header.
    const reader = request.body?.getReader()
    if (!reader) return Response.json({ error: 'Text krävs.' }, { status: 400 })
    const chunks: Uint8Array[] = []; let size = 0
    for (;;) {
      const chunk = await reader.read(); if (chunk.done) break
      size += chunk.value.length
      if (size > (audio ? (localOnly ? LOCAL_PCM_MAX : PCM_MAX_BYTES) : 8192)) { await reader.cancel(); return Response.json({ error: audio ? 'Inspelningen är för lång.' : 'Texten är för lång.' }, { status: 413 }) }
      chunks.push(chunk.value)
    }
    bytes = new Uint8Array(size); let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  } catch { return Response.json({ error: 'Ogiltig rösttext.' }, { status: 400 }) }
  if (audio) {
    if (bytes.length < 3200 || bytes.length % 2) return Response.json({ error: 'Inspelningen kunde inte läsas.' }, { status: 400 })
    if (pairedBrowser) return localVoiceUnavailable()
    if (localOnly) return localTranscription(request, bytes)
    try {
      const text = await transcribeAtlasSwedishPcm({ project: PLATFORM_COMPAT_PROJECT, operation: 'Atlas Swedish transcription trial',
        // Personal operator input, before any chat/project tool is executed.
        execution: { context: 'OPERATOR_INTERACTIVE', scope: GLOBAL_ONLY },
      }, bytes, request.signal)
      const elapsedMs = measure('transcription', 'ok', { audioMs: bytes.length / 32 })
      return Response.json({ text }, { headers: { 'Cache-Control': 'no-store', 'Server-Timing': 'atlas_transcription;dur=' + elapsedMs } })
    } catch {
      measure('transcription', 'failed', { audioMs: bytes.length / 32 })
      return Response.json({ error: 'Talet kunde inte tolkas. Kontrollera åtkomst och budget eller försök igen.', code: 'ATLAS_TRANSCRIPTION_UNAVAILABLE' }, { status: 503 }) }
  }
  let value: unknown
  try { value = JSON.parse(new TextDecoder().decode(bytes)) }
  catch { return Response.json({ error: 'Ogiltig rösttext.' }, { status: 400 }) }
  const body = value as { text?: unknown; voice?: unknown } | null
  if (!body || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 600 || !isAtlasSwedishVoice(body.voice)) {
    return Response.json({ error: 'Välj svensk röst och en text på högst 600 tecken.' }, { status: 400 })
  }
  if (localOnly) {
    if (body.voice === 'silent') return new Response(null, { status: 204 })
    const pinned = isAtlasSannaPlaybackPinned()
    if ((pinned && body.voice !== ATLAS_PINNED_SANNA_PLAYBACK) || (!pinned && body.voice === ATLAS_PINNED_SANNA_PLAYBACK)) {
      return Response.json({ error: 'Den valda Atlas-rösten är inte tillåten i det här läget.' }, { status: 403 })
    }
    if (body.voice === 'cillian') return pairedBrowser ? localVoiceUnavailable() : localSpeech(request, body.text.trim())
    if (!isPremiumAtlasVoice(body.voice) || await atlasPremiumVoiceBudget() === null)
      return Response.json({ error: 'Premiumröst är inte aktiverad eller budgeten saknas.' }, { status: 403 })
    try {
      // Only a distinct explicit premium selection can reach this governed call.
      // STT stays local, and all errors return text-only (no fallback or retry).
      const context = {
        project: PLATFORM_COMPAT_PROJECT, operation: ATLAS_PREMIUM_OPERATION,
        execution: { context: 'OPERATOR_INTERACTIVE' as const, scope: GLOBAL_ONLY },
      }
      return body.voice === ATLAS_PINNED_SANNA_PLAYBACK
        ? await streamPinnedAtlasSanna(context, body.text.trim(), request.signal)
        : await streamSwedishSpeech(context, body.text.trim(), ATLAS_PREMIUM_VOICES[body.voice].base, request.signal)
    } catch { return Response.json({ error: 'Premiumröst kunde inte spelas. Svaret finns kvar i text.', code: 'ATLAS_PREMIUM_VOICE_UNAVAILABLE' }, { status: 503 }) }
  }
  if (isLocalAtlasVoice(body.voice) || isPremiumAtlasVoice(body.voice)) return localVoiceUnavailable()
  try {
    const response = await streamSwedishSpeech({
      project: PLATFORM_COMPAT_PROJECT, operation: 'Atlas Swedish voice trial',
      // Human operator listening to personal Atlas assistance, not executing a
      // project's work. Project actions retain their existing chat/tool scopes.
      execution: { context: 'OPERATOR_INTERACTIVE', scope: GLOBAL_ONLY },
    }, body.text.trim(), body.voice, request.signal)
    const elapsedMs = measure('speech_headers', 'ok', { characters: body.text.trim().length })
    response.headers.set('Server-Timing', 'atlas_speech_headers;dur=' + elapsedMs)
    return response
  }
  catch {
    measure('speech_headers', 'failed', { characters: body.text.trim().length })
    return Response.json({ error: 'Rösten kunde inte spelas. Kontrollera röståtkomst och budget och försök igen.', code: 'ATLAS_SWEDISH_VOICE_UNAVAILABLE' }, { status: 503 }) }
}
