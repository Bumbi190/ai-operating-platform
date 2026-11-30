import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const mock=vi.hoisted(()=>({auth:vi.fn(),speech:vi.fn()}))
vi.mock('@/lib/auth/session',()=>({requireUserSession:mock.auth}))
vi.mock('@/lib/ai/openai-client',()=>({openAISpeech:mock.speech}))
vi.mock('@/lib/cost/governed-spend',()=>({PLATFORM_COMPAT_PROJECT:'fixture'}))
vi.mock('@/lib/governance/execution-stop',()=>({GLOBAL_ONLY:{kind:'GLOBAL_ONLY'},projectScope:vi.fn()}))
import { POST } from '@/app/api/chat/tts/route'
import { atlasLocalVoiceRequired,atlasVoiceLiveEnabled,atlasVoiceConversationEnabled } from '@/lib/atlas/voice-pilot/deployment'
import { browserVoicePilotEnabled } from '@/lib/atlas/voice-pilot/local-voice'
const request=()=>new Request('https://omniraos.se/api/chat/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'Hej Atlas'})})
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','');vi.stubEnv('ATLAS_VOICE_STREAM_MODE','');vi.stubEnv('VERCEL_ENV','production');vi.stubEnv('NODE_ENV','production');vi.stubEnv('VERCEL','1');vi.stubEnv('OPENAI_API_KEY','fixture-test-key');mock.auth.mockResolvedValue({ok:true,userId:'fixture'});mock.speech.mockResolvedValue(new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/mpeg'}}))})
afterEach(()=>vi.unstubAllEnvs())
describe('server-owned local voice release',()=>{
  it('paired mode activates managed entry without enabling the old streaming feature',()=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','paired')
    expect(atlasLocalVoiceRequired()).toBe(true)
    expect(atlasVoiceLiveEnabled()).toBe(true)
    expect(atlasVoiceConversationEnabled()).toBe(true)
    expect(browserVoicePilotEnabled(request())).toBe(true)
    expect(browserVoicePilotEnabled(new Request('https://app.omniraos.se/api/chat/tts'))).toBe(false)
    expect(process.env.ATLAS_VOICE_STREAM_MODE).toBe('')
  })
  it('unknown mode fails closed even when old live flag is set',()=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','paired-typo');vi.stubEnv('ATLAS_VOICE_STREAM_MODE','live')
    expect(atlasLocalVoiceRequired()).toBe(true)
    expect(atlasVoiceLiveEnabled()).toBe(false)
    expect(atlasVoiceConversationEnabled()).toBe(false)
  })
  it('development local mode enables only local managed entry, not production pairing',()=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','local');vi.stubEnv('VERCEL_ENV','');vi.stubEnv('NODE_ENV','development');vi.stubEnv('VERCEL','')
    expect(atlasVoiceConversationEnabled()).toBe(true);expect(atlasVoiceLiveEnabled()).toBe(false)
    expect(browserVoicePilotEnabled(request())).toBe(false)
  })
  it('does not silently activate paired mode in preview',()=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','paired');vi.stubEnv('VERCEL_ENV','preview');vi.stubEnv('ATLAS_VOICE_STREAM_MODE','pilot')
    expect(atlasVoiceConversationEnabled()).toBe(false)
    expect(browserVoicePilotEnabled(request())).toBe(false)
  })
  it('preserves the former flag behavior when the new mode is absent',()=>{
    expect(atlasLocalVoiceRequired()).toBe(false)
    expect(atlasVoiceConversationEnabled()).toBe(false)
    vi.stubEnv('ATLAS_VOICE_STREAM_MODE','live')
    expect(atlasVoiceConversationEnabled()).toBe(true)
  })
})
describe('retiring the old paid Atlas/Manager route',()=>{
  it.each(['paired','local','typo'])('blocks legacy speech in %s mode before provider or parsing',async mode=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE',mode)
    const malformed=new Request(request().url,{method:'POST',body:'not json'})
    const response=await POST(malformed)
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({code:'ATLAS_LOCAL_VOICE_UNAVAILABLE'})
    expect(mock.speech).not.toHaveBeenCalled()
  })
  it('checks authenticated user before the new route refusal',async()=>{
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','paired')
    mock.auth.mockResolvedValue({ok:false,response:new Response(null,{status:401})})
    expect((await POST(request())).status).toBe(401)
    expect(mock.speech).not.toHaveBeenCalled()
  })
  it('preserves legacy TTS when flag is absent',async()=>{
    expect((await POST(request())).status).toBe(200)
    expect(mock.speech).toHaveBeenCalledTimes(1)
  })
  it('guards both UI legacy speech and microphone; Manager has a central Atlas link',()=>{
    const runtime=readFileSync(join(process.cwd(),'lib/atlas/runtime.tsx'),'utf8')
    const manager=readFileSync(join(process.cwd(),'app/(platform)/manager/MissionControlClient.tsx'),'utf8')
    expect(runtime).toContain('if (legacyVoiceDisabled || voiceReadOnly) return')
    expect(runtime).toContain('if (voiceReadOnly || legacyVoiceDisabled) return () => {}')
    expect(manager).toContain('function toggleListening() {\n    if (legacyVoiceDisabled) return')
    expect(manager).toContain('async function speakText(text: string) {\n    if (legacyVoiceDisabled) return')
    expect(manager).toContain('legacyVoiceDisabled ? <Link href="/atlas"')
  })
})
