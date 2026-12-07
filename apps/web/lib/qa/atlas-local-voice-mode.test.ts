import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const cloud = vi.hoisted(() => ({ lookup: vi.fn(), speech: vi.fn(), stt: vi.fn(), access: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/atlas/voice-pilot/access', () => ({ guardAtlasVoiceAccess: cloud.access }))
vi.mock('@/lib/atlas/voice-pilot/elevenlabs', () => ({ availableSwedishVoices: cloud.lookup, streamSwedishSpeech: cloud.speech }))
vi.mock('@/lib/media/elevenlabs', () => ({ transcribeAtlasSwedishPcm: cloud.stt }))
vi.mock('@/lib/cost/governed-spend', () => ({ PLATFORM_COMPAT_PROJECT: 'platform' }))
vi.mock('@/lib/governance/execution-stop', () => ({ GLOBAL_ONLY: { kind: 'GLOBAL_ONLY' } }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({rpc: cloud.rpc}) }))
import { GET, POST } from '@/app/api/atlas/voice-pilot/speech/route'
import { preferredAtlasVoice } from '@/lib/atlas/voice-pilot/voices'
import { createPcmSpeechPlayer } from '@/lib/atlas/voice-pilot/player'
const url = 'http://localhost:3000/api/atlas/voice-pilot/speech'
const post = (body: unknown, target = url) => new Request(target, { method: 'POST', headers: { origin: new URL(target).origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const pcm = () => new Request(url, { method: 'POST', headers: { origin: new URL(url).origin, 'content-type': 'audio/pcm' }, body: new Uint8Array(3200) })
let fetcher: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.clearAllMocks(); cloud.access.mockResolvedValue(null); cloud.rpc.mockResolvedValue({data:50,error:null})
  vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED',''); vi.stubEnv('H1_SPEND_GATE','1')
  vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','local'); vi.stubEnv('NODE_ENV','development')
  vi.stubEnv('VERCEL_ENV',''); vi.stubEnv('VERCEL','')
  vi.stubEnv('ATLAS_LOCAL_VOICE_PORT','19354'); vi.stubEnv('ATLAS_LOCAL_VOICE_TOKEN','a'.repeat(64))
  fetcher = vi.fn(async (endpoint: string, _init?: RequestInit) => {
    if (endpoint.endsWith('/health')) return Response.json({status:'ready', provider:'zonos', voice:'cillian', paid:false})
    if (endpoint.endsWith('/stt')) return Response.json({text:'Hej Atlas',provider:'local-kb-whisper',paid:false})
    return new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm','X-Atlas-Voice-Provider':'local-zonos','X-Atlas-Voice-Paid':'false'}})
  })
  vi.stubGlobal('fetch',fetcher)
})
afterEach(() => { vi.unstubAllEnvs();vi.unstubAllGlobals() })
describe('local Atlas voice panel transport', () => {
  it('lists only local and silent, preferring local even if legacy aliases exist', async () => {
    const response=await GET(new Request(url));expect(response.status).toBe(200)
    const result=await response.json();expect(result.localOnly).toBe(true);expect(result.localReady).toBe(true)
    expect(result.voices.map((x: {key:string})=>x.key)).toEqual(['cillian','silent'])
    expect(preferredAtlasVoice([{key:'nova'},{key:'cillian'}])).toBe('cillian')
    expect(cloud.lookup).not.toHaveBeenCalled()
  })
  it('uses the pinned loopback speech gateway and never the cloud', async () => {
    const r=await POST(post({text:'Hej Atlas',voice:'cillian'}));expect(r.status).toBe(200)
    expect(r.headers.get('x-atlas-voice-paid')).toBe('false')
    expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:19354/tts')
    expect(JSON.parse(fetcher.mock.calls[0][1].body as string)).toEqual({mode:'local',voice:'cillian',text:'Hej Atlas'})
    expect(cloud.speech).not.toHaveBeenCalled()
  })
  it('transcribes locally without using the cloud adapter', async () => {
    const r=await POST(pcm());expect(r.status).toBe(200);expect(await r.json()).toEqual({text:'Hej Atlas'})
    expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:19354/stt');expect(cloud.stt).not.toHaveBeenCalled()
  })
  it('blocks premium and Nova even if the user sends a forged choice', async () => {
    for(const voice of ['anders','peter','nova','premium-anders','premium-peter'])expect((await POST(post({text:'Hej',voice}))).status).toBe(403)
    expect(fetcher).not.toHaveBeenCalled();expect(cloud.speech).not.toHaveBeenCalled()
  })
  it('silent mode has no provider request and does not enqueue sound', async () => {
    expect((await POST(post({text:'Hej',voice:'silent'}))).status).toBe(204)
    const request=vi.fn(),sink={prepare:vi.fn(async()=>{}),push:vi.fn(),stop:vi.fn(),dispose:vi.fn()}
    const player=createPcmSpeechPlayer({notice:vi.fn()},{request,sink})
    player.enqueue('Hej','silent');expect(request).not.toHaveBeenCalled();expect(sink.prepare).not.toHaveBeenCalled()
    player.dispose();expect(fetcher).not.toHaveBeenCalled()
  })
  it('fails closed on a dead local gateway, without paid fallback', async () => {
    fetcher.mockRejectedValue(new Error('offline'))
    expect((await POST(post({text:'Hej',voice:'cillian'}))).status).toBe(503)
    expect((await POST(pcm())).status).toBe(503)
    expect(cloud.speech).not.toHaveBeenCalled();expect(cloud.stt).not.toHaveBeenCalled()
  })
  it('rejects cloud deployment, non-loopback hosts and invalid token without any dispatch', async () => {
    vi.stubEnv('VERCEL_ENV','production');expect((await POST(post({text:'Hej',voice:'cillian'}))).status).toBe(503)
    vi.stubEnv('VERCEL_ENV','');expect((await POST(post({text:'Hej',voice:'cillian'},'https://app.omniraos.se/api/atlas/voice-pilot/speech'))).status).toBe(503)
    vi.stubEnv('ATLAS_LOCAL_VOICE_TOKEN','bad');expect((await POST(post({text:'Hej',voice:'cillian'}))).status).toBe(503)
    expect(fetcher).not.toHaveBeenCalled();expect(cloud.speech).not.toHaveBeenCalled()
  })
  it('requires authenticated operator and same origin', async () => {
    cloud.access.mockResolvedValue(new Response(null,{status:403}));expect((await POST(post({text:'Hej',voice:'cillian'}))).status).toBe(403)
    cloud.access.mockResolvedValue(null)
    expect((await POST(new Request(url,{method:'POST',headers:{origin:'https://evil.test','content-type':'application/json'},body:JSON.stringify({text:'Hej',voice:'cillian'})}))).status).toBe(403)
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('rejects a response claiming paid speech', async () => {
    fetcher.mockResolvedValue(new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm','X-Atlas-Voice-Provider':'local-zonos','X-Atlas-Voice-Paid':'true'}}))
    expect((await POST(post({text:'Hej',voice:'cillian'}))).status).toBe(503);expect(cloud.speech).not.toHaveBeenCalled()
  })
})

describe('explicit premium opt-in in the local pilot', () => {
  it('only offers premium after the canonical cap and hard-gate flags are verified', async () => {
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED','1')
    const r=await GET(new Request(url)); const data=await r.json()
    expect(data.premiumCapSek).toBe(50)
    expect(data.voices.map((x: {key:string})=>x.key)).toEqual(['cillian','silent','premium-anders','premium-peter'])
    expect(preferredAtlasVoice(data.voices)).toBe('cillian')
    expect(cloud.lookup).not.toHaveBeenCalled();expect(cloud.speech).not.toHaveBeenCalled()
  })
  it('only explicitly named premium choices dispatch via the governed operation', async () => {
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED','1')
    cloud.speech.mockResolvedValue(new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm'}}))
    const r=await POST(post({text:'Hej Atlas',voice:'premium-anders'}))
    expect(r.status).toBe(200)
    expect(cloud.speech).toHaveBeenCalledWith(expect.objectContaining({operation:'Atlas premium speech v1'}),'Hej Atlas','anders',expect.any(AbortSignal))
    for (const voice of ['nova','anders','peter']) expect((await POST(post({text:'Hej',voice}))).status).toBe(403)
    expect(cloud.speech).toHaveBeenCalledTimes(1)
    expect((await POST(pcm())).status).toBe(200)
    expect(cloud.stt).not.toHaveBeenCalled()
  })
  it('fails closed with absent SQL, invalid cap, zero cap or advisory mode', async () => {
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED','1')
    for(const result of [{data:null,error:null},{data:0,error:null},{data:51,error:null},{data:50,error:{message:'unavailable'}}]){
      cloud.rpc.mockResolvedValue(result)
      expect((await POST(post({text:'Hej',voice:'premium-peter'}))).status).toBe(403)
    }
    cloud.rpc.mockResolvedValue({data:50,error:null})
    vi.stubEnv('H1_SPEND_GATE','0')
    expect((await POST(post({text:'Hej',voice:'premium-peter'}))).status).toBe(403)
    expect(cloud.speech).not.toHaveBeenCalled()
  })
  it('returns text-only on paid failure with no retry or fallback', async () => {
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED','1')
    cloud.speech.mockRejectedValue(new Error('budget'))
    expect((await POST(post({text:'Hej',voice:'premium-peter'}))).status).toBe(503)
    expect(cloud.speech).toHaveBeenCalledTimes(1);expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('published origin paired mode',()=>{
  const publicUrl='https://app.omniraos.se/api/atlas/voice-pilot/speech'
  beforeEach(()=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','paired')
    vi.stubEnv('VERCEL_ENV','production')
    vi.stubEnv('NODE_ENV','production')
  })
  it('requires explicit pairing, no remote health probe, no provider lookup',async()=>{
    const r=await GET(new Request(publicUrl));expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({localOnly:true,localReady:false,pairingRequired:true,premiumCapSek:null})
    expect(fetcher).not.toHaveBeenCalled();expect(cloud.lookup).not.toHaveBeenCalled()
  })
  it('blocks public server PCM and local TTS and rejects unapproved legacy voices',async()=>{
    const audio=new Request(publicUrl,{method:'POST',headers:{origin:'https://app.omniraos.se','content-type':'audio/pcm'},body:new Uint8Array(3200)})
    expect((await POST(audio)).status).toBe(503)
    expect((await POST(post({text:'Hej',voice:'cillian'},publicUrl))).status).toBe(503)
    for(const voice of ['anders','peter','nova'])expect((await POST(post({text:'Hej',voice},publicUrl))).status).toBe(403)
    expect(cloud.stt).not.toHaveBeenCalled();expect(cloud.speech).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled()
  })
  it('permits only explicit premium through existing governed server route after cap readiness',async()=>{
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED','1')
    cloud.speech.mockResolvedValue(new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm'}}))
    const r=await POST(post({text:'Hej',voice:'premium-anders'},publicUrl));expect(r.status).toBe(200)
    expect(cloud.speech).toHaveBeenCalledWith(expect.objectContaining({operation:'Atlas premium speech v1'}),'Hej','anders',expect.any(AbortSignal))
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('fails closed outside exact origin or production',async()=>{
    expect((await GET(new Request('https://omniraos.se/api/atlas/voice-pilot/speech'))).status).toBe(503)
    vi.stubEnv('VERCEL_ENV','preview');expect((await GET(new Request(publicUrl))).status).toBe(503)
    expect(fetcher).not.toHaveBeenCalled();expect(cloud.lookup).not.toHaveBeenCalled()
  })
})
