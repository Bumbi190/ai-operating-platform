import test from 'node:test'
import assert from 'node:assert/strict'
import { runtimeFreeConfig, usableFreeGrant, getVerifiedFreeKey } from './owner-gemini-runtime-free.mjs'

const owner='3b372d65-3247-4abc-963f-fc259fe6dd78'
const id='4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'
const env={VERCEL_ENV:'production',ATLAS_GEMINI_RUNTIME_FREE:'1',ATLAS_GEMINI_RUNTIME_OWNER_USER_ID:owner,
 ATLAS_GEMINI_RUNTIME_WIF_PROVIDER:'projects/582565416077/locations/global/workloadIdentityPools/atlas-vercel/providers/omnira',
 ATLAS_GEMINI_RUNTIME_SERVICE_ACCOUNT:'atlas-live-verifier@gen-lang-client-0937852879.iam.gserviceaccount.com',
 ATLAS_GEMINI_RUNTIME_KEY_RESOURCE:'projects/582565416077/locations/global/keys/4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'}
const cfg=runtimeFreeConfig(env)
const expiry=new Date(50000).toISOString()
const lease={grant_id:id,user_id:owner,expires_at:expiry,claimed_at:null}
test('allows only explicit production free-project configuration and a fresh unused owner ticket',()=>{
 assert.ok(cfg)
 for(const changed of [{VERCEL_ENV:'preview'},{ATLAS_GEMINI_RUNTIME_FREE:'0'},
  {ATLAS_GEMINI_RUNTIME_OWNER_USER_ID:'*'},{ATLAS_GEMINI_RUNTIME_WIF_PROVIDER:env.ATLAS_GEMINI_RUNTIME_WIF_PROVIDER.replace('582565416077','703269354154')},
  {ATLAS_GEMINI_RUNTIME_KEY_RESOURCE:env.ATLAS_GEMINI_RUNTIME_KEY_RESOURCE.replace('582565416077','703269354154')},
  {ATLAS_GEMINI_RUNTIME_SERVICE_ACCOUNT:'somebody@another-prod.iam.gserviceaccount.com'}])assert.equal(runtimeFreeConfig({...env,...changed}),null)
 assert.deepEqual(usableFreeGrant(lease,owner,10000),{id,userId:owner,until:50000})
 for(const row of [{...lease,user_id:id},{...lease,claimed_at:expiry},{...lease,expires_at:new Date(400000).toISOString()},{...lease,expires_at:new Date(9999).toISOString()}])assert.equal(usableFreeGrant(row,owner,10000),null)
})
const cleanBilling={projectId:'gen-lang-client-0937852879',name:'projects/gen-lang-client-0937852879/billingInfo',billingEnabled:false,billingAccountName:''}
const mockResponse=data=>new Response(JSON.stringify(data),{status:200})
function google(billing=cleanBilling,failAt=-1){
 const req=[]
 const bodies=[{access_token:'federated-token'},{accessToken:'service-token'},billing,{keyString:'AIza_test_fixture_012345678901234567890'}]
 const fn=async (url,opts)=>{
  req.push([String(url),opts]);const step=req.length-1
  if(step===failAt)return new Response('refused',{status:403})
  return mockResponse(bodies[step])
 }
 return {fn,req}
}
test('does not fetch a Gemini key unless Google confirms exact project and no linked billing',async()=>{
 for(const bad of [{...cleanBilling,billingEnabled:true},{...cleanBilling,billingAccountName:'billingAccounts/active'},{...cleanBilling,projectId:'other'},{...cleanBilling,name:'projects/other/billingInfo'},{...cleanBilling,billingEnabled:undefined}]){
  const g=google(bad);assert.equal(await getVerifiedFreeKey(cfg,async()=> 'signed.jwt.fixture',g.fn),null);assert.equal(g.req.length,3)
 }
 for(let step=0;step<4;step++){const g=google(cleanBilling,step);assert.equal(await getVerifiedFreeKey(cfg,async()=> 'signed.jwt.fixture',g.fn),null);assert.equal(g.req.length,step+1)}
})
test('pins exchange, billing and key hosts to Google and never follows redirects',async()=>{
 const g=google()
 assert.equal(await getVerifiedFreeKey(cfg,async()=> 'signed.jwt.fixture',g.fn),'AIza_test_fixture_012345678901234567890')
 assert.deepEqual(g.req.map(([u])=>new URL(u).hostname),['sts.googleapis.com','iamcredentials.googleapis.com','cloudbilling.googleapis.com','apikeys.googleapis.com'])
 assert.ok(g.req.every(([,o])=>o.redirect==='error'&&o.cache==='no-store'))
 assert.equal(new URL(g.req[2][0]).pathname,'/v1/projects/582565416077/billingInfo')
 assert.match(String(g.req[0][1].body),/subject_token=signed.jwt.fixture/)
 assert.match(g.req[3][0],/projects\/582565416077\/locations\/global\/keys\//)
})

test('only one verified caller can consume a ticket, and no caller reaches the provider when verification fails',async()=>{
 const { claimVerifiedFreeGrant }=await import('./owner-gemini-runtime-free.mjs')
 const grant={id,userId:owner,until:50000}
 let claimed=false,opens=0
 const claim=async g=>{assert.equal(g.id,id);if(claimed)return false;claimed=true;return true}
 const open=async (key,deadline)=>{assert.equal(key,'verified-free-key');assert.equal(deadline,25000);opens++;return 'opened'}
 const opts={grant,claim,open,now:()=>10000}
 assert.equal(await claimVerifiedFreeGrant({...opts,verify:async()=>null}),null)
 assert.equal(claimed,false)
 const result=await Promise.all([1,2].map(()=>claimVerifiedFreeGrant({...opts,verify:async()=> 'verified-free-key'})))
 assert.equal(result.filter(x=>x==='opened').length,1)
 assert.equal(opens,1)
})

test('reports only fixed stages for failed checks and never logs provider data',async()=>{
 for(const [index,stage] of ['sts','service-account','billing','key'].entries()){
  const g=google(cleanBilling,index);const failures=[]
  assert.equal(await getVerifiedFreeKey(cfg,()=> 'signed.jwt.fixture',g.fn,undefined,(...args)=>failures.push(args)),null)
  assert.deepEqual(failures,[[stage,403]])
 }
 const g=google({...cleanBilling,billingEnabled:true});const failures=[]
 assert.equal(await getVerifiedFreeKey(cfg,()=> 'signed.jwt.fixture',g.fn,undefined,(...args)=>failures.push(args)),null)
 assert.deepEqual(failures,[['billing']]);assert.equal(g.req.length,3)
 assert.equal(await getVerifiedFreeKey(cfg,()=>null,g.fn,undefined,()=>{throw Error('diagnostic sink failed')}),null)
})

test('accepts a pinned Gemini authorization key without admitting malformed key strings',async()=>{
 const fixture=['AQ','x'.repeat(50)].join('.')
 const get=async key=>{const g=google();return getVerifiedFreeKey(cfg,()=> 'signed.jwt.fixture',async(url,options)=>String(url).endsWith('/keyString')?mockResponse({keyString:key}):g.fn(url,options))}
 assert.equal(await get(fixture),fixture)
 for(const malformed of [fixture+' suffix',fixture+'?key=x',fixture+'.extra','AQ.',null])assert.equal(await get(malformed),null)
})

test('paid demo requires exact paid account, active time window and validated project',async()=>{
 const {runtimePaidDemoConfig,openVerifiedPaidDemo}=await import('./owner-gemini-runtime-free.mjs')
 const payment={...env,ATLAS_GEMINI_RUNTIME_PAID_DEMO:'1',ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT:'billingAccounts/AAAAAA-BBBBBB-CCCCCC',ATLAS_GEMINI_RUNTIME_PAID_START:new Date(1000).toISOString(),ATLAS_GEMINI_RUNTIME_PAID_END:new Date(100000).toISOString()}
 const cfg=runtimePaidDemoConfig(payment,10000);assert.ok(cfg)
 assert.equal(runtimePaidDemoConfig(payment,100000),null)
 assert.equal(runtimePaidDemoConfig({...payment,VERCEL_ENV:'preview'},10000),null)
 assert.equal(runtimePaidDemoConfig({...payment,ATLAS_GEMINI_RUNTIME_PAID_END:new Date(500000000).toISOString()},10000),null)
 const wrong=google({...cleanBilling,billingEnabled:true,billingAccountName:'billingAccounts/XXXXXX-YYYYYY-ZZZZZZ'});assert.equal(await getVerifiedFreeKey(cfg,()=> 'signed.jwt.fixture',wrong.fn),null);assert.equal(wrong.req.length,3)
 assert.ok(await getVerifiedFreeKey(cfg,()=> 'signed.jwt.fixture',google({...cleanBilling,billingEnabled:true,billingAccountName:cfg.billingAccount}).fn))
 const opened=[];const admitted=[];const run=(key,lease)=>openVerifiedPaidDemo({config:cfg,now:()=>10000,verify:async()=>key,admit:async()=>{admitted.push(true);return lease},open:async(k,d)=>{opened.push(d);return true}})
 assert.equal(await run(null,55000),null);assert.equal(admitted.length,0)
 assert.equal(await run('synthetic',90000),null)
 assert.equal(await run('synthetic',55000),true);assert.deepEqual(opened,[55000])
})
