import 'server-only'
import { atlasLocalVoiceRequired } from './deployment'
/** Local development pilot: no public host or cloud fallback is authorised. */
export function localVoicePilotRequested() {
  return atlasLocalVoiceRequired()
}
export function browserVoicePilotEnabled(request: Request) {
  return process.env.ATLAS_LOCAL_VOICE_MODE === 'paired' && process.env.VERCEL_ENV === 'production'
    && new URL(request.url).origin === 'https://app.omniraos.se'
}
export function localVoiceConfig(request: Request) {
  if (process.env.ATLAS_LOCAL_VOICE_MODE !== 'local' || process.env.NODE_ENV !== 'development' || process.env.VERCEL_ENV || process.env.VERCEL) return null
  const url = new URL(request.url)
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return null
  const port = Number(process.env.ATLAS_LOCAL_VOICE_PORT), token = process.env.ATLAS_LOCAL_VOICE_TOKEN
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !token || !/^[a-f0-9]{64}$/i.test(token)) return null
  return { origin: 'http://127.0.0.1:' + port, token }
}
export const LOCAL_PCM_MAX = 960_000
export function localVoiceUnavailable() {
  return Response.json({ error: 'Lokal Atlas-röst är inte tillgänglig. Svaret finns kvar i text. Ingen betald reservröst används.', code: 'ATLAS_LOCAL_VOICE_UNAVAILABLE' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
}
async function requestLocal(request: Request, endpoint: '/health' | '/tts' | '/stt', type?: string, body?: BodyInit) {
  const config = localVoiceConfig(request)
  if (!config) throw new Error('local_config_required')
  return fetch(config.origin + endpoint, { method: endpoint === '/health' ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + config.token, ...(type ? { 'Content-Type': type } : {}) },
    body, cache: 'no-store', redirect: 'error', signal: AbortSignal.any([request.signal, AbortSignal.timeout(endpoint === '/health' ? 2000 : 55_000)]) })
}
async function readBounded(response: Response, max: number) {
  const reader = response.body?.getReader()
  if (!reader) throw Error('local_empty_response')
  const chunks: Uint8Array[] = []; let size = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.length
      if (size > max) { await reader.cancel(); throw Error('local_response_limit') }
      chunks.push(chunk.value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size); let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}
export async function localVoiceReady(request: Request) {
  try {
    const response = await requestLocal(request, '/health')
    if (!response.ok) return false
    const result = JSON.parse(new TextDecoder().decode(await readBounded(response, 4096)))
    return result.status === 'ready' && result.provider === 'zonos' && result.voice === 'cillian' && result.paid === false
  } catch { return false }
}
export async function localSpeech(request: Request, text: string) {
  try {
    const response = await requestLocal(request, '/tts', 'application/json', JSON.stringify({ mode: 'local', voice: 'cillian', text }))
    if (!response.ok || response.headers.get('content-type') !== 'audio/pcm' || response.headers.get('x-atlas-voice-provider') !== 'local-zonos' || response.headers.get('x-atlas-voice-paid') !== 'false') throw Error('invalid_local_speech')
    const bytes = await readBounded(response, 2_880_000)
    if (!bytes.length || bytes.length % 2) throw Error('invalid_local_pcm')
    return new Response(bytes.buffer as ArrayBuffer, { headers: { 'Content-Type': 'audio/pcm', 'Cache-Control': 'no-store', 'X-Atlas-Voice-Provider': 'local-zonos', 'X-Atlas-Voice-Paid': 'false' } })
  } catch { return localVoiceUnavailable() }
}
export async function localTranscription(request: Request, pcm: Uint8Array) {
  if (pcm.length > LOCAL_PCM_MAX) return Response.json({ error: 'Lokal inspelning får vara högst 30 sekunder.' }, { status: 413 })
  try {
    const response = await requestLocal(request, '/stt', 'audio/pcm', new Uint8Array(pcm).buffer)
    if (!response.ok) throw Error('local_stt_failed')
    const result = JSON.parse(new TextDecoder().decode(await readBounded(response, 16_384)))
    if (typeof result.text !== 'string' || result.provider !== 'local-kb-whisper' || result.paid !== false) throw Error('invalid_local_stt')
    return Response.json({ text: result.text }, { headers: { 'Cache-Control': 'no-store', 'X-Atlas-Voice-Paid': 'false' } })
  } catch { return localVoiceUnavailable() }
}
