import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const state=vi.hoisted(()=>({dispose:vi.fn(),log:vi.fn(),spend:vi.fn()}))
vi.mock('server-only',()=>({}))
vi.mock('@/lib/cost/governed-spend',async orig=>({
 ...await orig<typeof import('@/lib/cost/governed-spend')>(),
 withGovernedSpend:async(input:unknown,run:()=>Promise<unknown>)=>{state.spend(input);return run()},
 resolveGovernedProjectId:async()=>({ok:true,projectId:'11111111-1111-4111-8111-111111111111'})
}))
vi.mock('@/lib/cost/rates',()=>({getRates:async()=>({
 usd_sek:10.5,ideogram_v3_usd_per_image:0.08,elevenlabs_usd_per_1k_chars:0.24,
 elevenlabs_sound_usd_per_second:0.01,elevenlabs_scribe_v2_keyterms_usd_per_hour:0.27,
 openai_tts_1_usd_per_1k_chars:0.015,
})}))
vi.mock('@/lib/cost/track',async orig=>({
 ...await orig<typeof import('@/lib/cost/track')>(),
 logImageCost:state.log,logVoiceCost:state.log,logSoundCost:state.log,logLlmCost:state.log,
}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>({})}))
vi.mock('@/lib/governance/execution-signal',async orig=>({
 ...await orig<typeof import('@/lib/governance/execution-signal')>(),
 admitPhysicalRequest:async()=>{},
 watchExecutionAuthority:()=>({signal:new AbortController().signal,abortReason:null,authorityUnavailable:false,dispose:state.dispose})
}))
import { generateIdeogramV3,generateIdeogramLegacy } from '@/lib/media/image-client'
import { generateVoiceover,generateSoundEffect,streamAtlasSwedishVoice,transcribeAtlasSwedishPcm } from '@/lib/media/elevenlabs'
import { openAISpeech,openAIChatCompletion } from '@/lib/ai/openai-client'
import { MuapiProvider } from '@/lib/media/providers/muapi'
import { MUAPI_ENV } from '@/lib/media/providers/config'
import { ProviderDispatchUnknownError } from '@/lib/media/job/dispatch'
import { ProviderNotDispatchedError } from '@/lib/cost/governed-spend'
import { TEST_AUTONOMOUS_GLOBAL } from '@/lib/qa/execution-fixtures'
const ctx={project:{projectId:'11111111-1111-4111-8111-111111111111'},execution:TEST_AUTONOMOUS_GLOBAL,operation:'synthetic request boundary'}
const voiceId='DSL3PSQNPbkOavwmnYl1'
let mode='ok',fault:ProviderNotDispatchedError
const calls:{url:string;method:string;redirect?:RequestRedirect}[]=[]
const paidCalls=()=>calls.filter(x=>x.method==='POST')
const fakeFetch=vi.fn(async (input:RequestInfo|URL,init?:RequestInit)=>{
 const url=typeof input==='string'?input:input instanceof URL?input.href:input.url
 const method=init?.method??(input instanceof Request?input.method:'GET')
 const redirect=init?.redirect??(input instanceof Request?input.redirect:undefined)
 calls.push({url,method,redirect})
 if(method==='GET'&&url.includes('/v2/voices?'))return Response.json({voices:[{voice_id:voiceId}]})
 if(method!=='POST')throw Error('Unexpected fixture request')
 if(mode==='redirect') {
  // A simulated original request that returns a redirect. Following it would
  // produce a DNS error at a second destination; rejecting it stays ambiguous.
  if(redirect==='error')throw new TypeError('synthetic redirect refused')
  throw Object.assign(new TypeError('synthetic error at redirected destination'),{cause:{code:'ENOTFOUND'}})
 }
 if(mode==='typed_fetch')throw fault
 if(mode==='typed_body'||mode==='typed_refusal')return new Response(new ReadableStream({start(c){c.error(fault)}}),{status:mode==='typed_refusal'?400:200})
 if(url.includes('ideogram'))return Response.json({data:mode==='missing'?[]:[{url:'https://fixture.invalid/image.png',is_image_safe:true}]})
 if(url.includes('with-timestamps'))return Response.json({audio_base64:Buffer.from('fixture-audio').toString('base64'),alignment:{characters:['a'],character_start_times_seconds:[0],character_end_times_seconds:[1]}})
 if(url.includes('speech-to-text'))return Response.json({text:'fixture'})
 if(url.includes('sound-generation')||url.includes('/stream?')||url.includes('/audio/speech'))return new Response(mode==='missing'?new Uint8Array(0):new Uint8Array([0,64]),{headers:{'content-type':'audio/mpeg'}})
 if(url.includes('/chat/completions'))return Response.json({id:'chat-fixture',object:'chat.completion',created:1,model:'gpt-4o-mini',choices:[{index:0,message:{role:'assistant',content:'fixture'},finish_reason:'stop'}],usage:{prompt_tokens:2,completion_tokens:2,total_tokens:4}})
 if(url.includes('/api/v1/'))return Response.json({request_id:'req_fixture'})
 throw Error('Unexpected fixture endpoint')
})
beforeEach(()=>{
 calls.length=0;mode='ok';vi.clearAllMocks();fault=new ProviderNotDispatchedError('synthetic downstream refusal')
 state.log.mockImplementation(async()=>{if(mode==='typed_log')throw fault})
 vi.stubEnv('IDEOGRAM_API_KEY','fixture-key')
 vi.stubEnv('ELEVENLABS_API_KEY','fixture-key')
 vi.stubEnv('OPENAI_API_KEY','fixture-key')
 vi.stubGlobal('fetch',fakeFetch)
})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
const v3=()=>generateIdeogramV3(ctx,{prompt:'fixture'})
const legacy=()=>generateIdeogramLegacy(ctx,{prompt:'fixture',model:'V_3',num_images:1})
const voice=()=>generateVoiceover('fixture',ctx.execution,'victoria',ctx.project)
const sound=()=>generateSoundEffect('fixture',1,ctx.execution,ctx.project)
const stream=async()=>{const r=await streamAtlasSwedishVoice(ctx,'fixture',voiceId,new AbortController().signal);return r.arrayBuffer()}
const transcription=()=>transcribeAtlasSwedishPcm(ctx,new Uint8Array(64000),new AbortController().signal)
const speech=async()=>{const r=await openAISpeech(ctx,{model:'tts-1',input:'fixture',voice:'alloy'});return r.arrayBuffer()}
const chat=()=>openAIChatCompletion(ctx,{model:'gpt-4o-mini',max_tokens:32,messages:[{role:'user',content:'fixture'}]})
const muapi=()=>new MuapiProvider({env:{[MUAPI_ENV.enabled]:'1',[MUAPI_ENV.mode]:'test',[MUAPI_ENV.testKey]:'fixture-key-aaaaaaaaaaaaaaaa'}}).generateImage({model:'flux-dev-image',prompt:'fixture'})
describe('paid adapter request boundaries use one invocation and reject redirects',()=>{
 const paths=[['Ideogram V3',v3],['Ideogram legacy',legacy],['ElevenLabs voiceover',voice],['ElevenLabs sound',sound],['Atlas voice stream',stream],['Atlas transcription',transcription],['OpenAI speech',speech],['OpenAI SDK chat',chat],['MuAPI create',muapi]] as const
 it.each(paths)('%s supplies redirect error on the actual paid call',async(_name,run)=>{
  await run()
  expect(paidCalls()).toHaveLength(1)
  expect(paidCalls()[0].redirect).toBe('error')
 })
 it.each(paths)('%s does not repeat a simulated redirect failure',async(_name,run)=>{
  mode='redirect'
  await expect(run()).rejects.toBeDefined()
  expect(paidCalls()).toHaveLength(1)
  expect(paidCalls()[0].redirect).toBe('error')
 })
})
describe('older response evidence cannot become a safe retry',()=>{
 it.each([['legacy',legacy],['sound',sound]] as const)('%s missing successful response is ambiguous',async(_name,run)=>{
  mode='missing'
  await expect(run()).rejects.toBeInstanceOf(ProviderDispatchUnknownError)
  expect(paidCalls()).toHaveLength(1)
 })
 it.each([['legacy',legacy],['sound',sound]] as const)('%s body, refusal and accounting errors remain ambiguous',async(_name,run)=>{
  for(const failure of ['typed_body','typed_refusal','typed_log']){
   mode=failure;calls.length=0
   await expect(run()).rejects.toMatchObject({name:'ProviderDispatchUnknownError',cause:fault})
   expect(paidCalls()).toHaveLength(1)
  }
 })
 it('voice streaming does not trust a typed non-dispatch claim thrown by fetch',async()=>{
  mode='typed_fetch'
  await expect(stream()).rejects.toMatchObject({name:'ProviderDispatchUnknownError',cause:fault})
  expect(paidCalls()).toHaveLength(1);expect(state.dispose).toHaveBeenCalledTimes(1)
 })
 it('MuAPI unreadable create refusal stays unknown',async()=>{
  mode='typed_refusal'
  await expect(muapi()).rejects.toMatchObject({code:'MEDIA_DISPATCH_UNKNOWN',dispatchObservation:'response_lost',retryable:false})
  expect(paidCalls()).toHaveLength(1)
 })
})
