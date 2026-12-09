import test from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createServer} from 'vite'
test('the actual owner-preview route is private, strict and does not start a provider',async()=>{
 const root=process.cwd(), owner='3b372d65-3247-4abc-963f-fc259fe6dd78'
 const previous=Object.fromEntries(['VERCEL_ENV','ATLAS_GEMINI_OWNER_PREVIEW','ATLAS_GEMINI_OWNER_USER_ID'].map(k=>[k,process.env[k]]))
 const vite=await createServer({configFile:false,root,cacheDir:resolve(root,'.atlas-owner-test-vite'),server:{middlewareMode:true,hmr:false,watch:null},resolve:{alias:[
  {find:/^\.\/access$/,replacement:resolve(root,'e2e/atlas-owner-preview-access.ts')},
  {find:'@/lib/supabase/server',replacement:resolve(root,'e2e/atlas-owner-preview-supabase.ts')},
  {find:'server-only',replacement:resolve(root,'lib/qa/__stubs__/server-only.ts')},
  {find:'@',replacement:root}
 ]}})
 try{
  Object.assign(process.env,{VERCEL_ENV:'preview',ATLAS_GEMINI_OWNER_PREVIEW:'1',ATLAS_GEMINI_OWNER_USER_ID:owner})
  const {actor}=await vite.ssrLoadModule('/e2e/atlas-owner-preview-supabase.ts')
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
 }finally{
  for(const [k,v] of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v
  await vite.close()
 }
})
