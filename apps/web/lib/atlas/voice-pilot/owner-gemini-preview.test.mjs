import test from 'node:test'
import assert from 'node:assert/strict'
test('preview never exposes Live to a logged-out user, collaborator, other operator or production',async()=>{
 const m=await import('./owner-gemini-preview.mjs').catch(()=>null)
 assert.ok(m,'owner gate missing')
 const owner='3b372d65-3247-4abc-963f-fc259fe6dd78', other='5e374cfa-c4a9-4c0c-8e53-07012be883d6'
 const env={VERCEL_ENV:'preview',ATLAS_GEMINI_OWNER_PREVIEW:'1',ATLAS_GEMINI_OWNER_USER_ID:owner}
 const check=(actor,e=env)=>m.ownerGeminiPreviewAllowed(e,actor)
 assert.equal(check({userId:owner,activeOwner:true}),true)
 for(const actor of [null,{userId:owner,activeOwner:false},{userId:other,activeOwner:true},{userId:owner,activeOwner:true,revoked:true}])assert.equal(check(actor),false)
 assert.equal(check({userId:owner,activeOwner:true},{...env,VERCEL_ENV:'production'}),false)
 assert.equal(check({userId:owner,activeOwner:true},{...env,ATLAS_GEMINI_OWNER_PREVIEW:'0'}),false)
 assert.equal(check({userId:owner,activeOwner:true},{...env,ATLAS_GEMINI_OWNER_USER_ID:'*'}),false)
})
