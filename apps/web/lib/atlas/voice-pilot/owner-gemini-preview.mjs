const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export function ownerGeminiPreviewCandidate(env,userId){
 return env?.VERCEL_ENV==='preview'&&env?.ATLAS_GEMINI_OWNER_PREVIEW==='1'&&
  typeof env.ATLAS_GEMINI_OWNER_USER_ID==='string'&&uuid.test(env.ATLAS_GEMINI_OWNER_USER_ID)&&
  typeof userId==='string'&&uuid.test(userId)&&userId.toLowerCase()===env.ATLAS_GEMINI_OWNER_USER_ID.toLowerCase()
}
export function ownerGeminiPreviewAllowed(env,actor){
 return ownerGeminiPreviewCandidate(env,actor?.userId)&&actor?.activeOwner===true&&actor?.revoked!==true
}
