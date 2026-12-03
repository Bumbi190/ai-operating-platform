import { describe,it,expect,vi,beforeEach,afterEach,type Mock } from 'vitest'
import { webcrypto } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { BrowserVoicePair as Pair } from '@/lib/atlas/voice-pilot/browser-voice-pair'
const code='a'.repeat(43), token='b'.repeat(43)
const origin=()=> 'https://app.omniraos.se'
const pairReply=()=>Response.json({protocol:1,session:token,expiresInMs:3600000,idleExpiresInMs:600000,voice:'cillian',paid:false})
describe('browser local voice capability',()=>{
  type VoiceFetch=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>
  const requestUrl=(input:RequestInfo|URL)=>typeof input==='string'?input:input instanceof URL?input.href:input.url
  let send:Mock<VoiceFetch>
  beforeEach(()=>{send=vi.fn<VoiceFetch>(async (input)=>{
    const url=requestUrl(input)
    if(url.endsWith('/pair'))return pairReply()
    if(url.endsWith('/stt'))return Response.json({text:'Hej Atlas',provider:'local-kb-whisper',paid:false})
    if(url.endsWith('/tts'))return new Response(new Uint8Array([0,64]),{headers:{'Content-Type':'audio/pcm','X-Atlas-Voice-Provider':'local-zonos','X-Atlas-Voice-Paid':'false'}})
    return Response.json({revoked:true})
  })})
  afterEach(()=>vi.useRealTimers())
  it('only connects on explicit code and exact HTTPS origin; never uses a remote or arbitrary destination',async()=>{
    const wrong=new Pair(send,()=>{},()=> 'https://app.omniraos.se.evil.test')
    await expect(wrong.connect(12345,code)).rejects.toThrow();expect(send).not.toHaveBeenCalled()
    const pair=new Pair(send,()=>{},origin)
    await expect(pair.connect(1,code)).rejects.toThrow();expect(send).not.toHaveBeenCalled()
    await expect(pair.speech('Hej',new AbortController().signal)).rejects.toThrow();expect(send).not.toHaveBeenCalled()
    await pair.connect(12345,code)
    expect(send.mock.calls[0][0]).toBe('http://127.0.0.1:12345/pair')
    expect(send.mock.calls[0][1]).toMatchObject({credentials:'omit',targetAddressSpace:'loopback',redirect:'error',referrerPolicy:'no-referrer'})
    expect(new Headers(send.mock.calls[0][1]?.headers).get('Authorization')).toBeNull()
    expect(pair.ready()).toBe(true)
    await pair.disconnect()
  })
  it('sends TTS and PCM only to the paired loopback worker with the rotated capability',async()=>{
    const pair=new Pair(send,()=>{},origin);await pair.connect(23456,code)
    const signal=new AbortController().signal
    const speech=await pair.speech('Hej',signal);expect(speech.ok).toBe(true)
    const stt=await pair.transcribe(new Uint8Array(3200),signal);expect(stt).toBe('Hej Atlas')
    expect(send.mock.calls.slice(1).map(c=>c[0])).toEqual(['http://127.0.0.1:23456/tts','http://127.0.0.1:23456/stt'])
    expect(new Headers(send.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer '+token)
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
    expect(send.mock.calls.every(c=>requestUrl(c[0]).startsWith('http://127.0.0.1:'))).toBe(true)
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

describe('one-click v2 browser protocol',()=>{
  afterEach(()=>vi.unstubAllGlobals())
  const enc=(b:Uint8Array)=>Buffer.from(b).toString('base64url')
  async function setup(){
    vi.stubGlobal('crypto',webcrypto)
    const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])
    const jwk=await webcrypto.subtle.exportKey('jwk',keys.publicKey)
    const id=enc(new Uint8Array(await webcrypto.subtle.digest('SHA-256',Buffer.concat([Buffer.from(jwk.x!,'base64url'),Buffer.from(jwk.y!,'base64url')]))))
    const challenge=enc(new Uint8Array(32).fill(7))
    let proofVerified=false
    const fetcher=vi.fn(async (input:RequestInfo|URL,init?:RequestInit)=>{
      const url=typeof input==="string"?input:input instanceof URL?input.href:input.url
      if(url.endsWith('/challenge'))return Response.json({protocol:2,identity:id,challenge})
      if(url.endsWith('/connect')){
        const body=JSON.parse(String(init?.body))
        proofVerified=body.challenge===challenge&&await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},keys.publicKey,Buffer.from(body.signature,'base64url'),Buffer.from('AtlasVoice/v2|https://app.omniraos.se|'+challenge+'|'+id))
        return Response.json({protocol:2,session:token,expiresInMs:3600000,idleExpiresInMs:600000,voice:'cillian',paid:false})
      }
      return Response.json({revoked:true})
    })
    return {keys:keys as unknown as CryptoKeyPair,fetcher,proof:()=>proofVerified}
  }
  it('uses only fixed loopback with signed proof and never sends the private key or manual password',async()=>{
    const f=await setup(), pair=new Pair(f.fetcher,()=>{},origin)
    await pair.connectAutomatic(async()=>f.keys)
    expect(f.proof()).toBe(true)
    expect(f.fetcher.mock.calls.map(x=>x[0])).toEqual(['http://127.0.0.1:19354/challenge','http://127.0.0.1:19354/connect'])
    expect(JSON.parse(String(f.fetcher.mock.calls[0][1]?.body)).key).not.toHaveProperty('d')
    expect(pair.ready()).toBe(true)
    await pair.disconnect()
    expect(pair.ready()).toBe(false)
  })
  it('fails closed outside the exact origin or when the helper returns a mismatching identity',async()=>{
    const f=await setup(), wrong=new Pair(f.fetcher,()=>{},()=> 'https://omniraos.se')
    await expect(wrong.connectAutomatic(async()=>f.keys)).rejects.toThrow()
    expect(f.fetcher).not.toHaveBeenCalled()
    f.fetcher.mockResolvedValueOnce(Response.json({protocol:2,challenge:code,identity:token}))
    const pair=new Pair(f.fetcher,()=>{},origin)
    await expect(pair.connectAutomatic(async()=>f.keys)).rejects.toThrow()
    expect(pair.ready()).toBe(false);expect(f.fetcher).toHaveBeenCalledTimes(1)
  })
  it('keeps the normal hangup on the local disconnect path',()=>{
    const runtime=readFileSync('lib/atlas/runtime.tsx','utf8')
    expect(runtime).toContain("if (voiceSession.pairingRequired || voiceSession.pairing) voiceSession.disconnectLocalVoice(); else voiceSession.stopAll()")
    const ui=readFileSync('components/platform/os/LocalVoicePairingControls.tsx','utf8')
    expect(ui).not.toContain('type="password"')
    expect(ui).not.toContain('inputMode="numeric"')
  })
})
