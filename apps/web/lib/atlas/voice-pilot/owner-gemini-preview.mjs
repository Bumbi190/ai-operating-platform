const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
function ownerEnvironmentAllowed(env,now){
 if(env?.VERCEL_ENV==='preview')return env.ATLAS_GEMINI_OWNER_PREVIEW==='1'
 if(env?.VERCEL_ENV!=='production'||env.ATLAS_GEMINI_OWNER_PRODUCTION_ONE_SHOT!=='1')return false
 const until=Date.parse(env.ATLAS_GEMINI_OWNER_GRANT_UNTIL??'')
 return uuid.test(env.ATLAS_GEMINI_OWNER_GRANT_ID??'')&&Boolean(env.ATLAS_GEMINI_OWNER_TEST_KEY?.trim())&&Number.isFinite(until)&&until>now&&until<=now+300000
}
export function ownerGeminiPreviewCandidate(env,userId,now=Date.now()){
 return ownerEnvironmentAllowed(env,now)&&
  typeof env.ATLAS_GEMINI_OWNER_USER_ID==='string'&&uuid.test(env.ATLAS_GEMINI_OWNER_USER_ID)&&
  typeof userId==='string'&&uuid.test(userId)&&userId.toLowerCase()===env.ATLAS_GEMINI_OWNER_USER_ID.toLowerCase()
}
export function ownerGeminiPreviewAllowed(env,actor,now=Date.now()){
 return ownerGeminiPreviewCandidate(env,actor?.userId,now)&&actor?.activeOwner===true&&actor?.revoked!==true
}
