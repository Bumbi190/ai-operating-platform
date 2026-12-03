// Public runStep regression: actual legacy image adapter and governed spend,
// fake ledger primitives, authority I/O, storage, vision QA and provider fetch.
// No test-only production export or copied retry loop.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const state=vi.hoisted(()=>({spend:[] as string[],calls:0,downloads:0,uploads:0,qa:0,log:vi.fn(),dispose:vi.fn()}))
vi.mock('server-only',()=>({}))
vi.mock('@/lib/cost/budget-gate',async orig=>({
 ...await orig<typeof import('@/lib/cost/budget-gate')>(),
 reserveSpend:async()=>{state.spend.push('reserve');return {
  allowed:true,wouldAllow:true,advisoryOverride:false,reason:'ok',
  reservationId:'fixture-reservation',budgetSek:700,committedSek:0,reservedSek:0,headroomSek:700}},
 settleSpend:async()=>{state.spend.push('settle')},
 releaseSpend:async()=>{state.spend.push('release')},
 markSpendDispatchIntent:async()=>true,
 openOverrideReservation:async()=>'fixture-override',
}))
vi.mock('@/lib/governance/execution-stop',async orig=>({
 ...await orig<typeof import('@/lib/governance/execution-stop')>(),
 resolveExecutionStopForContract:async()=>({allowed:true,context:'AUTONOMOUS',scopesEvaluated:['PLATFORM_AUTOMATION'],
 resolution:'RESOLVED',globalPaused:false,projectPaused:null,reason:null,observed:null})
}))
vi.mock('@/lib/supabase/admin',()=>({
 createAdminClient:()=>({from:()=>({select:()=>({eq:()=>({limit:()=>({maybeSingle:async()=>({data:{id:'11111111-1111-4111-8111-111111111111'},error:null})})})})}),storage:{from:()=>({upload:async()=>{state.uploads++;return {error:null}},getPublicUrl:()=>({data:{publicUrl:'https://fixture.invalid/stored.png'}})})}})
}))
vi.mock('@/lib/cost/rates',()=>({getRates:async()=>({usd_sek:10.5,ideogram_v3_usd_per_image:0.08})}))
vi.mock('@/lib/cost/spend-gate-flag',()=>({isSpendGateEnforced:()=>true}))
vi.mock('@/lib/cost/track',()=>({logImageCost:state.log,logLlmCost:vi.fn()}))
vi.mock('@/lib/governance/execution-signal',async orig=>({
 ...await orig<typeof import('@/lib/governance/execution-signal')>(),
 admitPhysicalRequest:async()=>{},
 watchExecutionAuthority:()=>({signal:new AbortController().signal,abortReason:null,authorityUnavailable:false,dispose:state.dispose})
}))
// Other runner providers must never be reached by this test.
vi.mock('@/lib/ai/openai-client',()=>({
 openAIChatCompletion:()=>{throw Error('Unexpected OpenAI call')},
 openAIImageEdit:()=>{throw Error('Unexpected OpenAI call')},
 openAIImageGenerate:()=>{throw Error('Unexpected OpenAI call')}
}))
vi.mock('@/lib/ai/anthropic',()=>({getAnthropic:()=>({messages:{create:async()=>{state.qa++;return {content:[{type:'text',text:'PASS Score: 10/10 Reason: fixture'}]}}}})}))
import { TEST_AUTONOMOUS_GLOBAL } from '@/lib/qa/execution-fixtures'
import { runStep } from '@/lib/ai/runner'
const project={projectId:'11111111-1111-4111-8111-111111111111'}
const url='https://fixture.invalid/image.png'
const success=()=>Response.json({data:[{url,is_image_safe:true}]})
const run=()=>runStep({execution:TEST_AUTONOMOUS_GLOBAL,systemPrompt:'SAGA_ILLUSTRATIONS',userMessage:'["synthetic fixture"]',model:'gpt-image-1',runId:'22222222-2222-4222-8222-222222222222',maxImages:1,cost:project}).then(result=>JSON.parse(result.content) as {urls:string[];errors?:string[]})
let mode:'body429'|'log429'|'real429'|'ok'
let failure:Error&{status:number}
beforeEach(()=>{
 state.spend.length=0;state.calls=0;state.downloads=0;state.uploads=0;state.qa=0;vi.clearAllMocks();vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
 vi.stubEnv('IDEOGRAM_API_KEY','fixture-key');mode='ok'
 failure=Object.assign(new Error('synthetic downstream failure'),{status:429})
 state.log.mockImplementation(async()=>{if(mode==='log429'&&state.calls===1)throw failure})
 vi.stubGlobal('fetch',vi.fn(async (input:RequestInfo|URL,init?:RequestInit)=>{
  if(String(input)===url||String(input)==='https://fixture.invalid/stored.png') { state.downloads++;return new Response(new Uint8Array([0,64]),{headers:{'content-type':'image/png'}}) }
  expect(String(input)).toMatch(/api\.ideogram\.ai/)
  expect(init?.method).toBe('POST');expect(init?.redirect).toBe('error')
  state.calls++
  if(state.calls===1&&mode==='body429')return new Response(new ReadableStream({start(c){c.error(failure)}}),{status:200})
  if(state.calls===1&&mode==='real429')return new Response('synthetic rate limit',{status:429})
  return success()
 }))
})
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals()})
describe('actual legacy runner honors ambiguity before rate-limit backoff',()=>{
 it.each(['body429','log429'] as const)('successful HTTP followed by %s is one attempt, not a rate limit',async fault=>{
  mode=fault
  const result=run()
  await vi.runAllTimersAsync()
  const outcome=await result
  expect({posts:state.calls,spend:state.spend,disposed:state.dispose.mock.calls.length}).toEqual({posts:1,spend:['reserve','settle'],disposed:1})
  expect(outcome.urls).toEqual([])
  expect(outcome.errors).toHaveLength(1)
  expect(outcome.errors?.[0]).toContain('confirmed_evidence_failed')
  expect({downloads:state.downloads,uploads:state.uploads,qa:state.qa}).toEqual({downloads:0,uploads:0,qa:0})
 })
 it('actual readable 429 retains bounded backoff and releases only that refusal',async()=>{
  mode='real429'
  const result=run()
  await vi.runAllTimersAsync()
  await expect(result).resolves.toEqual({urls:['https://fixture.invalid/stored.png']})
  expect({posts:state.calls,spend:state.spend,disposed:state.dispose.mock.calls.length}).toEqual({posts:2,spend:['reserve','release','reserve','settle'],disposed:2})
  expect({downloads:state.downloads,uploads:state.uploads,qa:state.qa}).toEqual({downloads:2,uploads:1,qa:1})
 })
 it('ordinary success remains a single settled request',async()=>{
  await expect(run()).resolves.toEqual({urls:['https://fixture.invalid/stored.png']})
  expect({posts:state.calls,spend:state.spend,disposed:state.dispose.mock.calls.length}).toEqual({posts:1,spend:['reserve','settle'],disposed:1})
 })
})
