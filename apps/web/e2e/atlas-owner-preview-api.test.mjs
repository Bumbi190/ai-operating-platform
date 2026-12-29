import test from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createServer} from 'vite'
test('the actual owner-preview route is private, strict and does not start a provider',async()=>{
 const root=process.cwd(), owner='3b372d65-3247-4abc-963f-fc259fe6dd78'
 const previous=Object.fromEntries(['ATLAS_GEMINI_RUNTIME_ASSIST','ATLAS_GEMINI_RUNTIME_VOICE_TRIAL','ATLAS_GEMINI_RUNTIME_PAID_DEMO','ATLAS_GEMINI_RUNTIME_PAID_START','ATLAS_GEMINI_RUNTIME_PAID_END','ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT','VERCEL_ENV','ATLAS_GEMINI_OWNER_PREVIEW','ATLAS_GEMINI_OWNER_USER_ID','ATLAS_GEMINI_OWNER_PRODUCTION_ONE_SHOT','ATLAS_GEMINI_OWNER_TEST_KEY','ATLAS_GEMINI_OWNER_GRANT_ID','ATLAS_GEMINI_OWNER_GRANT_UNTIL','ATLAS_GEMINI_RUNTIME_FREE','ATLAS_GEMINI_RUNTIME_OWNER_USER_ID','ATLAS_GEMINI_RUNTIME_WIF_PROVIDER','ATLAS_GEMINI_RUNTIME_SERVICE_ACCOUNT','ATLAS_GEMINI_RUNTIME_KEY_RESOURCE'].map(k=>[k,process.env[k]]))
 const vite=await createServer({configFile:false,root,cacheDir:resolve(root,'.atlas-owner-test-vite'),server:{middlewareMode:true,hmr:false,watch:null},resolve:{alias:[
  {find:/^\.\/access$/,replacement:resolve(root,'e2e/atlas-owner-preview-access.ts')},
  {find:/^\.\/owner-gemini-runtime-store$/,replacement:resolve(root,'e2e/atlas-owner-preview-supabase.ts')},
  {find:'@/lib/atlas/voice-pilot/owner-gemini-runtime-verification',replacement:resolve(root,'e2e/atlas-owner-preview-supabase.ts')},
  {find:'@/lib/supabase/server',replacement:resolve(root,'e2e/atlas-owner-preview-supabase.ts')},
  {find:'server-only',replacement:resolve(root,'lib/qa/__stubs__/server-only.ts')},
  {find:'@',replacement:root}
 ]}})
 try{
  delete process.env.ATLAS_GEMINI_RUNTIME_ASSIST
  delete process.env.ATLAS_GEMINI_RUNTIME_VOICE_TRIAL
  delete process.env.ATLAS_GEMINI_RUNTIME_PAID_DEMO
  Object.assign(process.env,{VERCEL_ENV:'preview',ATLAS_GEMINI_OWNER_PREVIEW:'1',ATLAS_GEMINI_OWNER_USER_ID:owner})
  const {actor,freeTrial}=await vite.ssrLoadModule('/e2e/atlas-owner-preview-supabase.ts')
  const {GET}=await vite.ssrLoadModule('/app/api/atlas/gemini-owner/route.ts')
  const get=(headers={})=>GET(new Request('https://preview.example.test/api/atlas/gemini-owner',{headers}))
  assert.equal((await get()).status,404)
  actor.userId=owner
  assert.equal((await get({origin:'https://other.example.test'})).status,404)
  assert.equal((await get({'sec-fetch-site':'cross-site'})).status,404)
  actor.role='collaborator';assert.equal((await get()).status,404)
  actor.role='owner';actor.revoked_at='2026-01-01';assert.equal((await get()).status,404)
  actor.revoked_at=null;actor.dbError=true;assert.equal((await get()).status,404)
  actor.dbError=false
  const allowed=await get()
  assert.equal(allowed.status,200);assert.equal(allowed.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await allowed.json(),{mode:'owner-preview',voice:'Charon',providerConnected:false,grantConfigured:false,pageAccess:false})
  process.env.VERCEL_ENV='production';assert.equal((await get()).status,404)
  process.env.ATLAS_GEMINI_OWNER_PRODUCTION_ONE_SHOT='1'
  process.env.ATLAS_GEMINI_OWNER_TEST_KEY='local-test-credential'
  process.env.ATLAS_GEMINI_OWNER_GRANT_ID='4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'
  process.env.ATLAS_GEMINI_OWNER_GRANT_UNTIL=new Date(Date.now()+60000).toISOString()
  assert.equal((await get({'sec-fetch-site':'cross-site'})).status,404)
  actor.role='collaborator';assert.equal((await get()).status,404)
  actor.role='owner'
  const live=await get();assert.equal(live.status,200)
  assert.deepEqual(await live.json(),{durationSeconds:15,mode:'owner-preview',voice:'Charon',providerConnected:false,grantConfigured:true,pageAccess:false})
  process.env.ATLAS_GEMINI_RUNTIME_FREE='1'
  assert.equal((await get()).status,404,'invalid free setup must not fall through to the paid grant')
  Object.assign(process.env,{
    ATLAS_GEMINI_RUNTIME_OWNER_USER_ID:owner,
    ATLAS_GEMINI_RUNTIME_WIF_PROVIDER:'projects/582565416077/locations/global/workloadIdentityPools/atlas-vercel/providers/omnira',
    ATLAS_GEMINI_RUNTIME_SERVICE_ACCOUNT:'atlas-live-verifier@gen-lang-client-0937852879.iam.gserviceaccount.com',
    ATLAS_GEMINI_RUNTIME_KEY_RESOURCE:'projects/582565416077/locations/global/keys/4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'
  })
  assert.equal((await get()).status,404,'without an unclaimed free ticket, remain unavailable')
  freeTrial.available=true
  assert.equal((await (await get()).json()).grantConfigured,false,'no start without current free provider proof')
  freeTrial.verified=true
  assert.deepEqual(await (await get()).json(),{durationSeconds:15,freeOnly:true,mode:'owner-preview',voice:'Charon',providerConnected:false,grantConfigured:true,pageAccess:false})
  actor.role='collaborator';assert.equal((await get()).status,404)
  actor.role='owner';freeTrial.available=false
  process.env.ATLAS_GEMINI_RUNTIME_FREE='0'
  process.env.ATLAS_GEMINI_OWNER_GRANT_UNTIL=new Date(Date.now()-1000).toISOString()
  assert.equal((await get()).status,404)
  Object.assign(process.env,{
    ATLAS_GEMINI_RUNTIME_PAID_DEMO:'1',
    ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT:'billingAccounts/AAAAAA-BBBBBB-CCCCCC',
    ATLAS_GEMINI_RUNTIME_PAID_START:new Date(Date.now()-120000).toISOString(),
    ATLAS_GEMINI_RUNTIME_PAID_END:new Date(Date.now()-60000).toISOString(),
    ATLAS_GEMINI_RUNTIME_VOICE_TRIAL:'5e8ba37e-b419-4d93-bd8a-f81a29dc65c4@'+Date.now()
  })
  freeTrial.verified=false
  assert.equal((await (await get()).json()).grantConfigured,false)
  freeTrial.verified=true
  assert.deepEqual(await (await get()).json(),{paidDemo:true,singleTrial:true,mode:'owner-preview',voice:'Charon',providerConnected:false,grantConfigured:true,pageAccess:false})
  actor.role='collaborator';assert.equal((await get()).status,404)
  actor.role='owner';process.env.ATLAS_GEMINI_RUNTIME_VOICE_TRIAL='invalid'
  assert.equal((await get()).status,404)
  process.env.ATLAS_GEMINI_RUNTIME_ASSIST='owner-v1'
  const response={paidDemo:true,assistant:true,mode:'owner-preview',voice:'Charon',providerConnected:false,grantConfigured:true,pageAccess:false}
  for(let i=0;i<2;i++)assert.deepEqual(await (await get()).json(),response)
  freeTrial.verified=false
  assert.deepEqual(await (await get()).json(),{...response,grantConfigured:false})
  freeTrial.verified=true
  actor.role='collaborator';assert.equal((await get()).status,404)
  actor.role='owner';assert.equal((await get({origin:'https://other.example.test'})).status,404)
  process.env.ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT=''
  assert.equal((await get()).status,404)
 }finally{
  for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v
  await vite.close()
 }
})
