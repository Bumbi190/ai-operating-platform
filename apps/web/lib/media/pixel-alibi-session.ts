import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
export type PixelOAuth = {clientId:string;clientSecret:string;origin:string;key:Buffer}
type Payload={actor:string;until:number;value:string;state?:string}
type Purpose='state'|'grant'
export const PIXEL_ANALYTICS_PAGE='/analytics/pixel-alibi'
export const PIXEL_OAUTH_ROUTE='/api/media/pixel-alibi-analytics'
export const PIXEL_STATE_COOKIE='__Host-omnira-pixel-analytics-state'
export const PIXEL_GRANT_COOKIE='__Host-omnira-pixel-analytics-grant'
export const STATE_LIFETIME_SECONDS=600
export const GRANT_LIFETIME_SECONDS=30*24*60*60
export const PIXEL_PRIMARY_ORIGIN='https://app.omniraos.se'
export const PIXEL_APPROVED_SCOPES=['https://www.googleapis.com/auth/youtube.readonly','https://www.googleapis.com/auth/yt-analytics.readonly'] as const
const aad=(purpose:Purpose)=>Buffer.from('omnira:pixel-alibi:analytics:v1:'+purpose)
export function pixelOAuthConfig():PixelOAuth|null {
  const clientId=process.env.PIXEL_ALIBI_ANALYTICS_CLIENT_ID?.trim()
  const clientSecret=process.env.PIXEL_ALIBI_ANALYTICS_CLIENT_SECRET?.trim()
  const encoded=process.env.PIXEL_ALIBI_ANALYTICS_SESSION_KEY?.trim()
  if(!clientId || !clientSecret || !encoded || !/^[A-Za-z0-9_-]{43}$/.test(encoded) ||
      clientId===process.env.YOUTUBE_CLIENT_ID?.trim()) return null
  const key=Buffer.from(encoded,'base64url')
  if(key.length!==32 || key.toString('base64url')!==encoded) return null
  return {clientId,clientSecret,key,origin:PIXEL_PRIMARY_ORIGIN}
}
export function authUrl(cfg:PixelOAuth,state:string,challenge:string) {
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth')
  for(const [k,v] of Object.entries({client_id:cfg.clientId,redirect_uri:cfg.origin+PIXEL_OAUTH_ROUTE,response_type:'code',scope:PIXEL_APPROVED_SCOPES.join(' '),access_type:'offline',prompt:'consent select_account',include_granted_scopes:'false',state,code_challenge:challenge,code_challenge_method:'S256'})) url.searchParams.set(k,v)
  return url
}
export function encodeSession(cfg:PixelOAuth,purpose:Purpose,payload:Payload):string {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',cfg.key,iv)
  cipher.setAAD(aad(purpose))
  const body=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()])
  return [iv,cipher.getAuthTag(),body].map(p=>p.toString('base64url')).join('.')
}
export function decodeSession(cfg:PixelOAuth,purpose:Purpose,raw:string|undefined,actor:string,now=Date.now()):Payload|null {
  if(!raw || raw.length>3800 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(raw)) return null
  try {
    const [iv,tag,body]=raw.split('.').map(p=>Buffer.from(p,'base64url'))
    if(iv.length!==12 || tag.length!==16) return null
    const decipher=createDecipheriv('aes-256-gcm',cfg.key,iv)
    decipher.setAAD(aad(purpose)); decipher.setAuthTag(tag)
    const p=JSON.parse(Buffer.concat([decipher.update(body),decipher.final()]).toString('utf8')) as Payload
    return p.actor===actor && Number.isSafeInteger(p.until) && p.until>now &&
      typeof p.value==='string' && p.value.length>0 ? p : null
  } catch {return null}
}
