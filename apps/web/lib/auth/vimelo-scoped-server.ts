import 'server-only'
import {createHash,randomBytes} from 'node:crypto'
import {NextResponse} from 'next/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {VIMELO_SCOPE_COOKIE,VIMELO_SCOPE_HEADERS} from './vimelo-scoped-paths'

export const VIMELO_ORIGIN='https://app.omniraos.se'
export const VIMELO_SESSION_MAX_SECONDS=7*24*60*60
const TOKEN=/^[a-zA-Z0-9_-]{43}$/
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CONTROL=/[\x00-\x1f\x7f]/
type Row=Record<string,unknown>
export const isToken=(x:unknown):x is string=>typeof x==='string'&&TOKEN.test(x)
export const isUuid=(x:unknown):x is string=>typeof x==='string'&&UUID.test(x)
export const isRow=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x)
export const exactFields=(x:Row,fields:string[])=>Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k))
export function normalizeEmail(x:unknown):string|null{
 if(typeof x!=='string')return null
 const v=x.trim().toLowerCase()
 return v.length<=254&&EMAIL.test(v)&&!CONTROL.test(v)?v:null
}
export function normalizeDisplayName(x:unknown):string|null{
 if(typeof x!=='string')return null
 const v=x.trim()
 return v.length>=1&&v.length<=40&&!CONTROL.test(v)?v:null
}
export const accessEnabled=()=>process.env.OMNIRA_VIMELO_SCOPED_ACCESS_ENABLED==='true'
export const invitesEnabled=()=>accessEnabled()&&process.env.OMNIRA_VIMELO_SCOPED_INVITES_ENABLED==='true'&&process.env.VIMELO_WEEKLY_LEADS_ENABLED==='true'
export const mintToken=()=>randomBytes(32).toString('base64url')
export const digestToken=(x:string)=>createHash('sha256').update(x).digest('hex')

export function scopeReply(body:Row,status:number){
 return NextResponse.json(body,{status,headers:VIMELO_SCOPE_HEADERS})
}
export function rejectScope(status:number){
 return scopeReply({error:status===429?'Try again later':status===503?'Workspace unavailable':'Access denied'},status)
}

// Require exact production origin, or same-origin loopback outside production
// for synthetic local tests. No caller-supplied redirect or cross-site request.
function sameOrigin(request:Request):boolean{
 try {
  const u=new URL(request.url),o=request.headers.get('origin')
  const loopback=process.env.NODE_ENV!=='production'&&u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)
  return request.method==='POST'&&(u.origin===VIMELO_ORIGIN||loopback)&&o===u.origin
    &&(!request.headers.has('sec-fetch-site')||request.headers.get('sec-fetch-site')==='same-origin')
 } catch {return false}
}

export async function readScopePost(request:Request,maxBytes=640):Promise<{ok:true;body:Row}|{ok:false;status:number}>{
 if(!sameOrigin(request)||!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return {ok:false,status:403}
 const rawLength=request.headers.get('content-length')
 if(rawLength!==null&&(!/^\d+$/.test(rawLength)||Number(rawLength)>maxBytes))return {ok:false,status:400}
 const reader=request.body?.getReader()
 if(!reader)return {ok:false,status:400}
 try{
   const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,text=''
   for(;;){const {done,value}=await reader.read();if(done)break
     bytes+=value.byteLength
     if(bytes>maxBytes){await reader.cancel();return {ok:false,status:400}}
     text+=decoder.decode(value,{stream:true})
   }
   text+=decoder.decode()
   const body:unknown=JSON.parse(text)
   return isRow(body)?{ok:true,body}:{ok:false,status:400}
 }catch{return {ok:false,status:400}}finally{reader.releaseLock()}
}

function cookieValues(request:Request):string[]{
 return (request.headers.get('cookie')??'').split(';').map(x=>x.trim())
   .filter(x=>x.startsWith(VIMELO_SCOPE_COOKIE+'=')).map(x=>x.slice(VIMELO_SCOPE_COOKIE.length+1))
}
export const hasScopeCookie=(request:Request)=>cookieValues(request).length>0
export function readScopeCookie(request:Request):string|null{
 const values=cookieValues(request)
 return values.length===1&&isToken(values[0])?values[0]:null
}
export function expiresWithin(x:unknown,seconds:number):number|null{
 if(typeof x!=='string')return null
 const delta=Math.floor((Date.parse(x)-Date.now())/1000)
 return Number.isFinite(delta)&&delta>=1&&delta<=seconds?delta:null
}
export function setScopeCookie(response:NextResponse,value:string,maxAge:number){
 response.cookies.set(VIMELO_SCOPE_COOKIE,value,{httpOnly:true,secure:true,sameSite:'strict',path:'/',maxAge})
}

// Only audited RPC names; the server computes token digests and principals.
// Never forward raw provider or database errors, hashes, tokens or secrets.
type ScopeRpcName='vimelo_scope_issue'|'vimelo_scope_redeem'|'vimelo_scope_session'|'vimelo_scope_revoke'|'vimelo_scope_logout'|'vimelo_scope_weekly_read'|'vimelo_scope_weekly_review'|'vimelo_scope_weekly_progress'|'vimelo_scope_weekly_events'|'vimelo_scope_active_seat'
export async function scopeRpc(name:ScopeRpcName,args:Record<string,unknown>):Promise<Row|null>{
 try{
  const {data,error}=await (createAdminClient() as any).rpc(name,args)
  return !error&&isRow(data)?data:null
 }catch{return null}
}

export type VimeloWorkspaceScope=Readonly<{
 memberId:string;ownerId:string;projectId:string;displayName:string;expiresAt:string;sessionDigest:string;
}>
// Presentation only; DO NOT use this returned scope as write authorization.
// Future worklist RPCs must take the server-derived hash and independently
// invoke the transaction-locked membership/session guard inside every RPC.
export async function resolveVimeloWorkspaceSession(token:string|null|undefined):Promise<VimeloWorkspaceScope|null>{
 if(!accessEnabled()||!isToken(token))return null
 const sessionDigest=digestToken(token)
 const r=await scopeRpc('vimelo_scope_session',{p_session_hash:sessionDigest})
 if(r?.ok!==true||!isUuid(r.memberId)||!isUuid(r.ownerId)||!isUuid(r.projectId)||!normalizeDisplayName(r.displayName)||!expiresWithin(r.expiresAt,VIMELO_SESSION_MAX_SECONDS))return null
 return {memberId:r.memberId,ownerId:r.ownerId,projectId:r.projectId,displayName:normalizeDisplayName(r.displayName)!,expiresAt:r.expiresAt as string,sessionDigest}
}
