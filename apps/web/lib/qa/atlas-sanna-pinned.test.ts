import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ speech: vi.fn(), lookup: vi.fn(), access: vi.fn(), rpc: vi.fn(), stt: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/atlas/voice-pilot/access', () => ({ guardAtlasVoiceAccess: h.access }))
vi.mock('@/lib/media/elevenlabs', () => ({
  streamAtlasSwedishVoice: h.speech,
  listStandardVoiceIds: h.lookup,
  transcribeAtlasSwedishPcm: h.stt,
}))
vi.mock('@/lib/cost/governed-spend', () => ({ PLATFORM_COMPAT_PROJECT: 'platform' }))
vi.mock('@/lib/governance/execution-stop', () => ({ GLOBAL_ONLY: { kind: 'GLOBAL_ONLY' } }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc: h.rpc }) }))

import { GET, POST } from '@/app/api/atlas/voice-pilot/speech/route'
import { preferredAtlasVoice } from '@/lib/atlas/voice-pilot/voices'

const url = 'https://app.omniraos.se/api/atlas/voice-pilot/speech'
const host = 'https://app.omniraos.se'
const post = (voice: string) => new Request(url, {
  method: 'POST', headers: { origin: host, 'content-type': 'application/json' },
  body: JSON.stringify({ text: 'Hej André.', voice }),
})

beforeEach(() => {
  vi.clearAllMocks()
  h.access.mockResolvedValue(null)
  h.rpc.mockResolvedValue({ data: 50, error: null })
  h.speech.mockImplementation(async () => new Response(new Uint8Array([0,64]), { headers: { 'Content-Type': 'audio/pcm' } }))
  vi.stubEnv('ATLAS_LOCAL_VOICE_MODE', 'paired')
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED', '1')
  vi.stubEnv('ATLAS_PREMIUM_VOICE_PIN', 'sanna')
  vi.stubEnv('H1_SPEND_GATE', '1')
})
afterEach(() => vi.unstubAllEnvs())

describe('pinned ElevenLabs Sanna output for paired Atlas', () => {
  it('initializes with only the fixed voice and retains local microphone pairing', async () => {
    const response = await GET(new Request(url))
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result).toMatchObject({
      pairingRequired: true, localOnly: true, pinnedVoice: 'premium-sanna', premiumCapSek: 50,
      voices: [{ key: 'premium-sanna', label: 'Sanna · svensk (ElevenLabs)' }],
    })
    expect(preferredAtlasVoice(result.voices)).toBe('premium-sanna')
    expect(h.lookup).not.toHaveBeenCalled()
  })

  it('keeps the selected identity when the cap is missing, but returns no callable voice', async () => {
    h.rpc.mockResolvedValue({ data: null, error: null })
    const response = await GET(new Request(url))
    expect(await response.json()).toMatchObject({ pinnedVoice: 'premium-sanna', voices: [], premiumCapSek: null })
    expect((await POST(post('premium-sanna'))).status).toBe(403)
    expect((await POST(post('cillian'))).status).toBe(403)
    expect(h.speech).not.toHaveBeenCalled()
  })

  it('uses the exact reviewed Sanna and Eleven v4 for every turn without depending on the Office flag', async () => {
    vi.stubEnv('ATLAS_NOVA_VOICE_APPROVED', '')
    vi.stubEnv('ATLAS_NOVA_VOICE_ID', '')
    for (let turn = 0; turn < 3; turn++) expect((await POST(post('premium-sanna'))).status).toBe(200)
    expect(h.speech).toHaveBeenCalledTimes(3)
    for (const [ctx, text, voice, signal, options] of h.speech.mock.calls) {
      expect(ctx).toMatchObject({ operation: 'Atlas premium speech v1' })
      expect(text).toBe('Hej André.')
      expect(voice).toBe('4xkUqaR9MYOJHoaC1Nak')
      expect(signal).toBeInstanceOf(AbortSignal)
      expect(options).toEqual({ modelId: 'eleven_v4' })
    }
    for (const other of ['cillian','anders','nova','premium-anders','premium-peter']) {
      expect((await POST(post(other))).status).toBe(403)
    }
    expect(h.speech).toHaveBeenCalledTimes(3)
    expect(h.stt).not.toHaveBeenCalled()
  })

  it('requires the voice flag and its dedicated cap without changing other providers, and never retries', async () => {
    vi.stubEnv('H1_SPEND_GATE', '0')
    h.rpc.mockResolvedValueOnce({data:null,error:null})
    expect((await POST(post('premium-sanna'))).status).toBe(403)
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED', '0')
    expect((await POST(post('premium-sanna'))).status).toBe(403)
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED', '1')
    expect(h.speech).not.toHaveBeenCalled()
    h.speech.mockRejectedValue(new Error('unavailable'))
    expect((await POST(post('premium-sanna'))).status).toBe(503)
    expect(h.speech).toHaveBeenCalledOnce()
  })

  it('leaves normal premium and Agent Office routes untouched when the pin is not set', async () => {
    vi.stubEnv('ATLAS_PREMIUM_VOICE_PIN', '')
    const response = await GET(new Request(url))
    const result = await response.json()
    expect(result).not.toHaveProperty('pinnedVoice')
    expect(result.voices.map((voice: { key: string }) => voice.key)).toEqual(['cillian', 'silent', 'premium-anders', 'premium-peter'])
    expect((await POST(post('premium-sanna'))).status).toBe(403)
    expect((await POST(post('premium-anders'))).status).toBe(200)
  })
})

describe('the Anders pin is separate from the Nova selection', () => {
  beforeEach(() => {
    vi.stubEnv('ATLAS_PREMIUM_VOICE_PIN', 'anders')
    vi.stubEnv('H1_SPEND_GATE', '')
    vi.stubEnv('ATLAS_NOVA_VOICE_APPROVED', 'true')
    vi.stubEnv('ATLAS_NOVA_VOICE_ID', '4xkUqaR9MYOJHoaC1Nak')
    h.rpc.mockResolvedValue({ data: 25, error: null })
  })

  it('advertises only Anders while keeping speech recognition local', async () => {
    expect(await (await GET(new Request(url))).json()).toMatchObject({
      pairingRequired: true, localOnly: true, pinnedVoice: 'premium-anders', premiumCapSek: 25,
      voices: [{ key: 'premium-anders', label: 'Premium · Anders (ElevenLabs)' }],
    })
  })

  it('only dispatches Anders through the existing guarded speech operation', async () => {
    const response = await POST(post('premium-anders'))
    expect(response.status).toBe(200)
    expect(h.speech).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'Atlas premium speech v1' }),
      'Hej André.', 'DSL3PSQNPbkOavwmnYl1', expect.any(AbortSignal),
    )
    for (const voice of ['premium-sanna', 'nova', 'cillian']) expect((await POST(post(voice))).status).toBe(403)
    expect(h.speech).toHaveBeenCalledOnce()
  })

  it('does not dispatch when the dedicated budget is unavailable', async () => {
    h.rpc.mockResolvedValue({ data: null, error: null })
    expect(await (await GET(new Request(url))).json()).toMatchObject({ pinnedVoice: 'premium-anders', voices: [], premiumCapSek: null })
    expect((await POST(post('premium-anders'))).status).toBe(403)
    expect(h.speech).not.toHaveBeenCalled()
  })
})
