import test from 'node:test'
import assert from 'node:assert/strict'
import {runtimePaidDemoConfig,openVerifiedVoiceTrial,openVerifiedPaidDemo} from './owner-gemini-runtime-free.mjs'

const start=1_800_000_000_000
const owner='3b372d65-3247-4abc-963f-fc259fe6dd78'
const id='4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'
const env={
 VERCEL_ENV:'production',ATLAS_GEMINI_RUNTIME_PAID_DEMO:'1',ATLAS_GEMINI_RUNTIME_OWNER_USER_ID:owner,
 ATLAS_GEMINI_RUNTIME_WIF_PROVIDER:'projects/582565416077/locations/global/workloadIdentityPools/atlas-vercel/providers/omnira',
 ATLAS_GEMINI_RUNTIME_SERVICE_ACCOUNT:'atlas-live-verifier@gen-lang-client-0937852879.iam.gserviceaccount.com',
 ATLAS_GEMINI_RUNTIME_KEY_RESOURCE:'projects/582565416077/locations/global/keys/'+id,
 ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT:'billingAccounts/AAAAAA-BBBBBB-CCCCCC',
 ATLAS_GEMINI_RUNTIME_PAID_START:new Date(start-360000).toISOString(),
 ATLAS_GEMINI_RUNTIME_PAID_END:new Date(start-60000).toISOString(),
 ATLAS_GEMINI_RUNTIME_VOICE_TRIAL:id+'@'+start
}
const config=runtimePaidDemoConfig(env,start)
test('only an explicit new production ticket after demo expiry admits a manual call',()=>{
 assert.equal(config.trialId,id)
 assert.equal(config.until-start,86400000)
 for(const change of [{VERCEL_ENV:'preview'},{ATLAS_GEMINI_RUNTIME_PAID_DEMO:'0'},
  {ATLAS_GEMINI_RUNTIME_PAID_END:new Date(start+1).toISOString()},
  {ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT:''},{ATLAS_GEMINI_RUNTIME_OWNER_USER_ID:'other'},
  ...[undefined,'','other@'+start,id+'@1',id+'@'+start+'@2'].map(ATLAS_GEMINI_RUNTIME_VOICE_TRIAL=>({ATLAS_GEMINI_RUNTIME_VOICE_TRIAL}))]){
   assert.equal(runtimePaidDemoConfig({...env,...change},start),null)
 }
 for(const now of [start-1,config.until,config.until+1])assert.equal(runtimePaidDemoConfig(env,now),null)
})
test('concurrent starts consume one server UUID, cannot enter old demo, and provide no client-controlled deadline',async()=>{
 let claimed=false,opens=0,admissions=0
 const opts={config,now:()=>start,verify:async()=> 'verified',
  claim:async(key,user)=>{assert.equal(key,id);assert.equal(user,owner);if(claimed)return 'used';claimed=true;return true},
  open:async(key,...args)=>{assert.equal(key,'verified');assert.deepEqual(args,[]);opens++}}
 assert.equal(await openVerifiedPaidDemo({...opts,admit:async()=>{admissions++;return start+45000}}),null)
 assert.equal(admissions,0)
 assert.deepEqual((await Promise.all([openVerifiedVoiceTrial(opts),openVerifiedVoiceTrial(opts)])).sort(),['opened','used'])
 assert.equal(opens,1)
})
test('verification, claim error, cancellation or late authorization never opens a call',async()=>{
 let claimed=0,opened=0,now=start
 const opts={config,now:()=>now,verify:async()=> 'verified',claim:async()=>{claimed++;return true},open:async()=>{opened++}}
 for(const change of [{verify:async()=>null},{signal:AbortSignal.abort()},{config:null},
 {verify:async()=>{now=config.until;return 'late'}}]){
  now=start;assert.equal(await openVerifiedVoiceTrial({...opts,...change}),null)
 }
 assert.equal(claimed,0)
 for(const claim of [async()=>false,async()=>{throw new Error('offline')},async()=>{now=config.until;return true}]){
  now=start;assert.equal(await openVerifiedVoiceTrial({...opts,claim}),null)
 }
 assert.equal(opened,0)
})
