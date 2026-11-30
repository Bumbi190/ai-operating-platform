import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest'
import { BrowserVoicePair as Pair } from '@/lib/atlas/voice-pilot/browser-voice-pair'
const code='a'.repeat(43), token='b'.repeat(43)
const origin=()=> 'https://omniraos.se'
const pairReply=()=>Response.json({protocol:1,session:token,expiresInMs:3600000,idleExpiresInMs:600000,voice:'cillian',paid:false})
describe('browser local voice capability',()=>{
  let send:ReturnType<typeof vi.fn>
  beforeEach(()=>{send=vi.fn(async (url:string)=>{
    if(url.endsWith('/pair'))return pairReply()
    if(url.endsWith('/stt'))return Response.json({text:'Hej Atlas',provider:'local-kb-whisper',paid:false})
    if(url.endsWith('/tts'))return new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm','X-Atlas-Voice-Provider':'local-zonos','X-Atlas-Voice-Paid':'false'}})
    return Response.json({revoked:true})
  })})
  afterEach(()=>vi.useRealTimers())
  it('only connects on explicit code and exact HTTPS origin; never uses a remote or arbitrary destination',async()=>{
    const wrong=new Pair(send,()=>{},()=> 'https://omniraos.se.evil.test')
    await expect(wrong.connect(12345,code)).rejects.toThrow();expect(send).not.toHaveBeenCalled()
    const pair=new Pair(send,()=>{},origin)
    await expect(pair.connect(1,code)).rejects.toThrow();expect(send).not.toHaveBeenCalled()
    await expect(pair.speech('Hej',new AbortController().signal)).rejects.toThrow();expect(send).not.toHaveBeenCalled()
    await pair.connect(12345,code)
    expect(send.mock.calls[0][0]).toBe('http://127.0.0.1:12345/pair')
    expect(send.mock.calls[0][1]).toMatchObject({credentials:'omit',targetAddressSpace:'loopback',redirect:'error',referrerPolicy:'no-referrer'})
    expect(send.mock.calls[0][1].headers.Authorization).toBeUndefined()
    expect(pair.ready()).toBe(true)
    await pair.disconnect()
  })
  it('sends TTS and PCM only to the paired loopback worker with the rotated capability',async()=>{
    const pair=new Pair(send,()=>{},origin);await pair.connect(23456,code)
    const signal=new AbortController().signal
    const speech=await pair.speech('Hej',signal);expect(speech.ok).toBe(true)
    const stt=await pair.transcribe(new Uint8Array(3200),signal);expect(stt).toBe('Hej Atlas')
    expect(send.mock.calls.slice(1).map(c=>c[0])).toEqual(['http://127.0.0.1:23456/tts','http://127.0.0.1:23456/stt'])
    expect(send.mock.calls[1][1].headers.Authorization).toBe('Bearer '+token)
    await pair.disconnect();expect(pair.ready()).toBe(false)
    await expect(pair.speech('Hej',signal)).rejects.toThrow()
    expect(send.mock.calls.at(-1)?.[0]).toBe('http://127.0.0.1:23456/revoke')
  })
  it('disconnection retires a late pair reply',async()=>{
    let reply!:(r:Response)=>void
    send.mockImplementationOnce(()=>new Promise(r=>{reply=r}))
    const pair=new Pair(send,()=>{},origin);const pending=pair.connect(23456,code)
    await pair.disconnect();reply(pairReply());await expect(pending).rejects.toThrow();expect(pair.ready()).toBe(false)
  })
  it('expires locally and denies stale sessions without paid fallback',async()=>{
    vi.useFakeTimers();const pair=new Pair(send,()=>{},origin);await pair.connect(23456,code)
    await vi.advanceTimersByTimeAsync(600001);expect(pair.ready()).toBe(false)
    await expect(pair.transcribe(new Uint8Array(3200),new AbortController().signal)).rejects.toThrow()
    expect(send.mock.calls.every(c=>c[0].startsWith('http://127.0.0.1:'))).toBe(true)
  })
  it('refuses paid or malformed local speech even with success headers',async()=>{
    const pair=new Pair(send,()=>{},origin);await pair.connect(23456,code)
    send.mockResolvedValueOnce(new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm','X-Atlas-Voice-Provider':'local-zonos','X-Atlas-Voice-Paid':'true'}}))
    await expect(pair.speech('Hej',new AbortController().signal)).rejects.toThrow()
    expect(send).toHaveBeenCalledTimes(2);await pair.disconnect()
  })
  it('clears capability after local expiry response and never retries the voice',async()=>{
    const pair=new Pair(send,()=>{},origin);await pair.connect(23456,code)
    send.mockResolvedValueOnce(new Response(null,{status:403}))
    await expect(pair.speech('Hej',new AbortController().signal)).rejects.toThrow()
    expect(pair.ready()).toBe(false);expect(send).toHaveBeenCalledTimes(2)
  })
})
