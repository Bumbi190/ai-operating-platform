import { afterEach, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const cloud = vi.hoisted(() => ({ lookup: vi.fn(), speech: vi.fn(), stt: vi.fn() }))
vi.mock('@/lib/atlas/voice-pilot/access', () => ({ guardAtlasVoiceAccess: async () => null }))
vi.mock('@/lib/atlas/voice-pilot/elevenlabs', () => ({ availableSwedishVoices: cloud.lookup, streamSwedishSpeech: cloud.speech }))
vi.mock('@/lib/media/elevenlabs', () => ({ transcribeAtlasSwedishPcm: cloud.stt }))
vi.mock('@/lib/cost/governed-spend', () => ({ PLATFORM_COMPAT_PROJECT: 'platform' }))
vi.mock('@/lib/governance/execution-stop', () => ({ GLOBAL_ONLY: { kind: 'GLOBAL_ONLY' } }))
import { GET, POST } from '@/app/api/atlas/voice-pilot/speech/route'
afterEach(() => vi.unstubAllEnvs())
const run = process.env.ATLAS_LOCAL_PHYSICAL_TEST === '1' ? it : it.skip
run('pairs a real local worker with the existing Atlas route using a session-only token', async () => {
  const parent = join(process.cwd(), '..', '..', '..')
  const require = createRequire(import.meta.url)
  // Use native Node ESM for the existing .mjs bridge, not a second fake engine.
  const worker = join(parent,'gateway.mjs')
  const token=randomBytes(32).toString('hex')
  // An ephemeral loopback port belongs exclusively to this test process.
  const child=spawn(process.execPath,['--input-type=module','-e',
    "import { createGateway } from " + JSON.stringify('file:///'+worker.replaceAll('\\','/')) + ";const g=await createGateway({token:process.env.ATLAS_TEST_TOKEN});console.log('READY '+g.origin);process.stdin.on('data',async()=>{await g.close();process.exit(0)});process.stdin.resume()"],
    {env:{...process.env,ATLAS_TEST_TOKEN:token},stdio:['pipe','pipe','pipe'],windowsHide:true})
  const done=new Promise<number|null>(resolve=>child.once('close',resolve))
  child.stderr?.resume()
  const ready=await new Promise<string>((resolve,reject)=>{
    let buf='';const timer=setTimeout(()=>reject(Error('gateway_timeout')),12000)
    child.on('error',e=>{clearTimeout(timer);reject(e)})
    child.stdout?.on('data',part=>{buf+=part.toString();const m=/READY (http:\/\/127\.0\.0\.1:\d+)/.exec(buf);if(m){clearTimeout(timer);resolve(m[1])}})
    child.once('close',()=>{clearTimeout(timer);reject(Error('gateway_exit'))})
  }).catch(async e=>{child.kill();await done;throw e})
  try {
    vi.stubEnv('ATLAS_LOCAL_VOICE_MODE','local');vi.stubEnv('NODE_ENV','development')
    vi.stubEnv('VERCEL_ENV','');vi.stubEnv('VERCEL','')
    vi.stubEnv('ATLAS_PREMIUM_VOICE_ENABLED','');vi.stubEnv('ATLAS_LOCAL_VOICE_PORT',new URL(ready).port);vi.stubEnv('ATLAS_LOCAL_VOICE_TOKEN',token)
    const url='http://localhost:3000/api/atlas/voice-pilot/speech'
    const list=await GET(new Request(url));expect(list.status).toBe(200)
    expect(await list.json()).toMatchObject({localOnly:true,localReady:true,premiumCapSek:null})
    const t=performance.now()
    const speak=await POST(new Request(url,{method:'POST',headers:{origin:'http://localhost:3000','content-type':'application/json'},body:JSON.stringify({voice:'cillian',text:'Hej! Jag är Atlas. Jag arbetar lokalt med dina projekt.'})}))
    const bytes=Buffer.from(await speak.arrayBuffer())
    expect(speak.status).toBe(200);expect(speak.headers.get('x-atlas-voice-paid')).toBe('false');expect(bytes.length).toBeGreaterThan(10000)
    const ffmpeg='D:/Program/AI-videoproduktion/FFmpeg/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'
    const fixture='D:/Program/AI-ljudproduktion/ZONOS3-Mini-Pilot/voice-qa-20261128/listening-review/zonos-cillian.wav'
    const raw=execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-nostdin','-i',fixture,'-f','s16le','-ar','16000','-ac','1','pipe:1'])
    const stt=await POST(new Request(url,{method:'POST',headers:{origin:'http://localhost:3000','content-type':'audio/pcm'},body:new Uint8Array(raw)}))
    expect(stt.status).toBe(200);expect((await stt.json()).text).toContain('skogen')
    expect(cloud.lookup).not.toHaveBeenCalled();expect(cloud.speech).not.toHaveBeenCalled();expect(cloud.stt).not.toHaveBeenCalled()
    console.log('ATLAS_REAL_LOCAL_ROUTE_PASS', JSON.stringify({audioBytes:bytes.length,elapsedMs:Math.round(performance.now()-t),paidCalls:0,auth:'mock operator only'}))
  } finally {child.stdin?.end('stop');const timer=setTimeout(()=>child.kill(),10000);await done;clearTimeout(timer)}
},75000)
