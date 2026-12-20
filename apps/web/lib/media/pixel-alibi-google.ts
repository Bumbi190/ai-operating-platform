import 'server-only'
import {readOnlyScopes} from './pixel-alibi-analytics'
import {PIXEL_OAUTH_ROUTE,type PixelOAuth} from './pixel-alibi-session'
type Grant={accessToken:string;refreshToken:string|null}
export async function exchangePixelGrant(cfg:PixelOAuth,input:{code:string;verifier:string}|{refresh:string}):Promise<Grant> {
  const params=new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret})
  const exchange='code' in input
  const extra=exchange?{code:input.code,code_verifier:input.verifier,grant_type:'authorization_code',redirect_uri:cfg.origin+PIXEL_OAUTH_ROUTE}:{refresh_token:input.refresh,grant_type:'refresh_token'}
  for(const [key,value] of Object.entries(extra)) if(typeof value==='string') params.set(key,value)
  let result:{access_token?:unknown;refresh_token?:unknown;scope?:unknown;token_type?:unknown}
  try {
    const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:params,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8_000)})
    if(!res.ok) throw new Error()
    result=await res.json()
  } catch {throw new Error('google_authorization_failed')}
  if(!result || typeof result.access_token!=='string' || !result.access_token || typeof result.token_type!=='string' || result.token_type.toLowerCase()!=='bearer') throw new Error('google_authorization_failed')
  if((exchange || result.scope!==undefined) && !readOnlyScopes(result.scope)) throw new Error('wrong_scope')
  const refreshToken=typeof result.refresh_token==='string' && result.refresh_token.length<1900 ? result.refresh_token : null
  if(exchange && !refreshToken) throw new Error('refresh_missing')
  return {accessToken:result.access_token,refreshToken}
}
