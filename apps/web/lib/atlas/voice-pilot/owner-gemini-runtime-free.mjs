const PROJECT_NUMBER='582565416077'
const PROJECT_ID='gen-lang-client-0937852879'
const BILLING_RESOURCE='projects/'+PROJECT_ID+'/billingInfo'
const OAUTH_SCOPE='https://www.googleapis.com/auth/cloud-platform'
const STS='https://sts.googleapis.com/v1/token'
const SA='atlas-live-verifier@'+PROJECT_ID+'.iam.gserviceaccount.com'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const provider=new RegExp('^projects/'+PROJECT_NUMBER+'/locations/global/workloadIdentityPools/[a-z][a-z0-9-]{2,31}/providers/[a-z][a-z0-9-]{2,31}$')
const keyName=new RegExp('^projects/'+PROJECT_NUMBER+'/locations/global/keys/[a-f0-9-]{36}$','i')
export function runtimeFreeConfig(env){
 if(env?.VERCEL_ENV!=='production'||env.ATLAS_GEMINI_RUNTIME_FREE!=='1')return null
 const {ATLAS_GEMINI_RUNTIME_OWNER_USER_ID:owner,ATLAS_GEMINI_RUNTIME_WIF_PROVIDER:wif,ATLAS_GEMINI_RUNTIME_SERVICE_ACCOUNT:account,ATLAS_GEMINI_RUNTIME_KEY_RESOURCE:key}=env
 if(!uuid.test(owner??'')||!provider.test(wif??'')||account!==SA||!keyName.test(key??''))return null
 return {owner:owner.toLowerCase(),wif,account,key}
}
// Separate production opt-in. The previous trial or a client query cannot unlock reuse.
export function runtimeAssistantConfig(env){
 if(env?.ATLAS_GEMINI_RUNTIME_ASSIST!=='owner-v1'||env.ATLAS_GEMINI_RUNTIME_PAID_DEMO!=='1')return null
 const base=runtimeFreeConfig({...env,ATLAS_GEMINI_RUNTIME_FREE:'1'})
 const billingAccount=env.ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT??''
 return base&&/^billingAccounts\/[A-Z0-9]{6}(?:-[A-Z0-9]{6}){2}$/i.test(billingAccount)?{...base,billingAccount}:null
}
export function runtimePaidDemoConfig(env,now=Date.now()){
 if(env?.ATLAS_GEMINI_RUNTIME_PAID_DEMO!=='1')return null
 const base=runtimeFreeConfig({...env,ATLAS_GEMINI_RUNTIME_FREE:'1'})
 const billingAccount=env.ATLAS_GEMINI_RUNTIME_PAID_BILLING_ACCOUNT??''
 const previousEnd=Date.parse(env.ATLAS_GEMINI_RUNTIME_PAID_END??'')
 // A single, explicitly issued trial can follow a closed demo. It never renews the six-call window.
 const ticket=env.ATLAS_GEMINI_RUNTIME_VOICE_TRIAL
 let start=Date.parse(env.ATLAS_GEMINI_RUNTIME_PAID_START??''),until=previousEnd,trialId
 if(ticket!==undefined){
  if(typeof ticket!=='string')return null
  const parts=ticket.split('@')
  if(parts.length!==2||!uuid.test(parts[0])||!/^\d{13}$/.test(parts[1]))return null
  trialId=parts[0]
  start=Number(parts[1])
  until=start+86400000
  if(!Number.isFinite(previousEnd)||previousEnd>start)return null
 }
 if(!base||!/^billingAccounts\/[A-Z0-9]{6}(?:-[A-Z0-9]{6}){2}$/i.test(billingAccount)||!Number.isFinite(start)||!Number.isFinite(until)||start>now||until<=now||until-start>432000000)return null
 return {...base,billingAccount,start,until,...(trialId?{trialId}:{})}
}
export function usableFreeGrant(row,owner,now=Date.now()){
 if(!row||!uuid.test(owner??'')||!uuid.test(row.grant_id??'')||row.user_id!==owner||row.claimed_at!==null)return null
 const until=Date.parse(row.expires_at)
 return Number.isFinite(until)&&until>now&&until<=now+300000?{id:row.grant_id,userId:owner,until}:null
}
export async function getVerifiedFreeKey(config,getSubjectToken,fetcher=fetch,outerSignal,onFailure){
 let stage='config',statusCode
 const fail=()=>{try{if(statusCode===undefined)onFailure?.(stage);else onFailure?.(stage,statusCode)}catch{}return null}
 if(!config||!uuid.test(config.owner??'')||!provider.test(config.wif??'')||config.account!==SA||!keyName.test(config.key??''))return fail()
 const deadline=AbortSignal.timeout(8500)
 const signal=outerSignal?AbortSignal.any([outerSignal,deadline]):deadline
 const json=async (url,options)=>{
  if(signal.aborted)return null
  const r=await fetcher(url,{...options,signal,redirect:'error',cache:'no-store'})
  if(!r.ok){statusCode=r.status;return null}
  return signal.aborted?null:await r.json()
 }
 const validToken=t=>typeof t==='string'&&t.length>10&&t.length<12000&&/^[A-Za-z0-9._~-]+$/.test(t)
 try{
  stage='vercel-oidc'
  if(signal.aborted)return fail()
  const subject=await getSubjectToken()
  if(!validToken(subject))return fail()
  const body=new URLSearchParams({
   audience:'//iam.googleapis.com/'+config.wif,
   grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',
   requested_token_type:'urn:ietf:params:oauth:token-type:access_token',
   subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
   subject_token:subject,scope:OAUTH_SCOPE,
  })
  stage='sts'
  const sts=await json(STS,{method:'POST',body,headers:{'Content-Type':'application/x-www-form-urlencoded'}})
  if(!validToken(sts?.access_token))return fail()
  stage='service-account'
  const minted=await json('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+config.account+':generateAccessToken',{
   method:'POST',headers:{Authorization:'Bearer '+sts.access_token,'Content-Type':'application/json'},
   body:JSON.stringify({scope:[OAUTH_SCOPE],lifetime:'300s'}),
  })
  if(!validToken(minted?.accessToken))return fail()
  stage='billing'
  const authorization={headers:{Authorization:'Bearer '+minted.accessToken}}
  const status=await json('https://cloudbilling.googleapis.com/v1/projects/'+PROJECT_NUMBER+'/billingInfo',authorization)
  if(status?.projectId!==PROJECT_ID||status.name!==BILLING_RESOURCE)return fail()
  if(config.billingAccount!==undefined){
   if(!/^billingAccounts\/[A-Z0-9]{6}(?:-[A-Z0-9]{6}){2}$/i.test(config.billingAccount)||status.billingEnabled!==true||status.billingAccountName!==config.billingAccount)return fail()
  }else if(status.billingEnabled!==false||(status.billingAccountName!==undefined&&status.billingAccountName!==''))return fail()
  stage='key'
  const result=await json('https://apikeys.googleapis.com/v2/'+config.key+'/keyString',authorization)
  return !signal.aborted&&typeof result?.keyString==='string'&&/^(?:AIza|AQ\.)[A-Za-z0-9_-]{20,100}$/.test(result.keyString)?result.keyString:fail()
 }catch{return fail()}
}

/** An owner gets one insert, even across tabs and deployments. Never infer a ticket from a client. */
export async function openVerifiedVoiceTrial({config,verify,claim,open,now=Date.now,signal}){
 const ready=()=>config&&uuid.test(config.trialId??'')&&!signal?.aborted&&now()>=config.start&&now()<config.until
 if(!ready())return null
 try{
  const key=await verify()
  if(!key||!ready())return null
  const result=await claim(config.trialId,config.owner)
  if(result==='used')return 'used'
  if(result!==true||!ready())return null
  // The ticket limits when a call may start. The owner ends the live stream.
  await open(key)
  return 'opened'
 }catch{return null}
}

export async function openVerifiedPaidDemo({config,verify,admit,open,now=Date.now,signal}){
 const ready=()=>config&&!config.trialId&&!signal?.aborted&&now()>=config.start&&now()<config.until
 if(!ready())return null
 try{
  const key=await verify()
  if(!key||!ready())return null
  const deadline=await admit(config)
  const entered=now()
  if(!ready()||!Number.isFinite(deadline)||deadline<=entered||deadline>entered+45000||deadline>config.until)return null
  return await open(key,deadline)
 }catch{return null}
}

export async function claimVerifiedFreeGrant({grant,verify,claim,open,now=Date.now,signal}){
 const ready=()=>grant&&!signal?.aborted&&now()<grant.until
 if(!ready())return null
 try{
  const key=await verify()
  if(!key||!ready()||await claim(grant)!==true||!ready())return null
  return await open(key,Math.min(now()+15000,grant.until))
 }catch{return null}
}
