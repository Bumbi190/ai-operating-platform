import {NextRequest,NextResponse} from 'next/server'
import {resolvePlatformOperator} from '@/lib/auth/platform-operator'
import {isOAuthState,newOAuthState} from '@/lib/media/youtube-oauth'
import {assertPixelChannel} from '@/lib/media/pixel-alibi-analytics'
import {exchangePixelGrant} from '@/lib/media/pixel-alibi-google'
import {authUrl,decodeSession,encodeSession,pixelOAuthConfig,PIXEL_PRIMARY_ORIGIN,PIXEL_ANALYTICS_PAGE,PIXEL_GRANT_COOKIE,PIXEL_STATE_COOKIE,STATE_LIFETIME_SECONDS,GRANT_LIFETIME_SECONDS} from '@/lib/media/pixel-alibi-session'
export const dynamic='force-dynamic'
export const runtime='nodejs'
const cookie={httpOnly:true,secure:true,sameSite:'lax' as const,path:'/'}
const noStore={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}
function go(result:string){
  const to=new URL(PIXEL_ANALYTICS_PAGE,PIXEL_PRIMARY_ORIGIN)
  to.searchParams.set('result',result)
  return NextResponse.redirect(to,{status:303,headers:noStore})
}
function fail(status:number){return new NextResponse(null,{status,headers:noStore})}
export async function POST(request:NextRequest){
  if(request.headers.get('origin')!==PIXEL_PRIMARY_ORIGIN) return fail(403)
  const actor=await resolvePlatformOperator()
  if(!actor.ok) return fail(403)
  let action:FormDataEntryValue|null
  try {action=(await request.formData()).get('action')} catch {return fail(400)}
  if(action==='disconnect') {
    const response=go('disconnected')
    response.cookies.set(PIXEL_GRANT_COOKIE,'',{...cookie,maxAge:0})
    response.cookies.set(PIXEL_STATE_COOKIE,'',{...cookie,maxAge:0})
    return response
  }
  if(action!=='connect') return fail(400)
  const cfg=pixelOAuthConfig()
  if(!cfg) return go('not_configured')
  const s=newOAuthState()
  const response=NextResponse.redirect(authUrl(cfg,s.state,s.codeChallenge),{status:303,headers:noStore})
  response.cookies.set(PIXEL_STATE_COOKIE,encodeSession(cfg,'state',{actor:actor.actor,state:s.state,value:s.codeVerifier,until:Date.now()+STATE_LIFETIME_SECONDS*1000}),{...cookie,maxAge:STATE_LIFETIME_SECONDS})
  return response
}
export async function GET(request:NextRequest){
  const actor=await resolvePlatformOperator()
  if(!actor.ok) return fail(403)
  const cfg=pixelOAuthConfig()
  if(!cfg) return go('not_configured')
  const state=request.nextUrl.searchParams.get('state')
  const s=decodeSession(cfg,'state',request.cookies.get(PIXEL_STATE_COOKIE)?.value,actor.actor)
  if(!isOAuthState(state) || state!==s?.state) return go('state_invalid')
  const finish=(result:string)=>{
    const response=go(result)
    response.cookies.set(PIXEL_STATE_COOKIE,'',{...cookie,maxAge:0})
    return response
  }
  const code=request.nextUrl.searchParams.get('code')
  if(!code || code.length>2048 || request.nextUrl.searchParams.has('error')) return finish('denied')
  try {
    const g=await exchangePixelGrant(cfg,{code,verifier:s.value})
    await assertPixelChannel(g.accessToken)
    if(!g.refreshToken) return finish('authorization_failed')
    const response=finish('connected')
    response.cookies.set(PIXEL_GRANT_COOKIE,encodeSession(cfg,'grant',{actor:actor.actor,value:g.refreshToken,until:Date.now()+GRANT_LIFETIME_SECONDS*1000}),{...cookie,maxAge:GRANT_LIFETIME_SECONDS})
    return response
  } catch(e) {
    return finish(e instanceof Error && (e.message==='wrong_channel' || e.message==='wrong_scope') ? e.message : 'authorization_failed')
  }
}
