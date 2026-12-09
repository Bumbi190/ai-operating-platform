import test from 'node:test'
import assert from 'node:assert/strict'
test('the private test grant opens one provider connection across concurrent instances',async()=>{
 const m=await import('./owner-gemini-session.mjs').catch(()=>null)
 assert.ok(m,'owner session grants missing')
 const now=1000, owner='3b372d65-3247-4abc-963f-fc259fe6dd78', id='4e8ba37e-b419-4d93-bd8a-f81a29dc65c4'
 const env={VERCEL_ENV:'preview',ATLAS_GEMINI_OWNER_PREVIEW:'1',ATLAS_GEMINI_OWNER_USER_ID:owner,ATLAS_GEMINI_OWNER_TEST_KEY:'ephemeral-fixture',ATLAS_GEMINI_OWNER_GRANT_ID:id,ATLAS_GEMINI_OWNER_GRANT_UNTIL:new Date(now+60000).toISOString()}
 const grant=m.resolveOwnerGeminiGrant(env,owner,now)
 assert.equal(grant.id,id)
 assert.equal(m.resolveOwnerGeminiGrant({...env,VERCEL_ENV:'production'},owner,now),null)
 assert.equal(m.resolveOwnerGeminiGrant(env,owner,now+60000),null)
 const used=new Set();let dispatches=0
 const claim=async g=>{if(used.has(g.id))return false;used.add(g.id);return true}
 const open=()=>{dispatches++;return 'socket'}
 const opt={grant,claim,open,now:()=>now}
 const [a,b]=await Promise.all([m.claimOwnerGeminiSession(opt),m.claimOwnerGeminiSession(opt)])
 assert.equal([a,b].filter(x=>x==='socket').length,1)
 assert.equal(dispatches,1)
 assert.equal(await m.claimOwnerGeminiSession({...opt,claim:async()=>{throw Error('db')}}),null)
 assert.equal(dispatches,1)
})
