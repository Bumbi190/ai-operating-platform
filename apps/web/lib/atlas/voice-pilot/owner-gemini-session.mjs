import { ownerGeminiPreviewCandidate } from './owner-gemini-preview.mjs'
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export function resolveOwnerGeminiGrant(env,userId,now=Date.now()){
 if(!ownerGeminiPreviewCandidate(env,userId,now))return null
 const id=env.ATLAS_GEMINI_OWNER_GRANT_ID, key=env.ATLAS_GEMINI_OWNER_TEST_KEY
 const until=Date.parse(env.ATLAS_GEMINI_OWNER_GRANT_UNTIL??'')
 if(typeof id!=='string'||!uuid.test(id)||typeof key!=='string'||!key||!Number.isFinite(until)||until<=now||until>now+900000)return null
 return {id,userId,key,until,oneShot:env.VERCEL_ENV==='production'}
}
export async function claimOwnerGeminiSession({grant,claim,open,now=Date.now,signal}){
 if(!grant||signal?.aborted||now()>=grant.until)return null
 try{
  if(await claim({id:grant.id,userId:grant.userId})!==true||signal?.aborted||now()>=grant.until)return null
  return await open(Math.min(now()+(grant.oneShot?15000:45000),grant.until))
 }catch{return null}
}
