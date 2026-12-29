import {beforeEach,expect,it,vi} from 'vitest'
import {NextRequest} from 'next/server'
import {randomBytes} from 'node:crypto'
import {encodeSession,pixelOAuthConfig,PIXEL_GRANT_COOKIE,PIXEL_STATE_COOKIE} from '../media/pixel-alibi-session'
const h=vi.hoisted(()=>({operator:vi.fn(),exchange:vi.fn(),identity:vi.fn()}))
vi.mock('@/lib/auth/platform-operator',()=>({resolvePlatformOperator:h.operator}))
vi.mock('@/lib/media/youtube-oauth',()=>({isOAuthState:(s:unknown)=>s==='fixture-state'}))
vi.mock('@/lib/media/pixel-alibi-google',()=>({exchangePixelGrant:h.exchange}))
vi.mock('@/lib/media/pixel-alibi-analytics',()=>({assertPixelChannel:h.identity}))
import {GET,POST} from '../../app/api/media/pixel-alibi-analytics/route'
const origin='https://app.omniraos.se',url=origin+'/api/media/pixel-alibi-analytics'
beforeEach(()=>{
  vi.resetAllMocks()
  vi.stubEnv('PIXEL_ALIBI_ANALYTICS_CLIENT_ID','fixture-separate')
  vi.stubEnv('PIXEL_ALIBI_ANALYTICS_CLIENT_SECRET','fixture-secret')
  vi.stubEnv('PIXEL_ALIBI_ANALYTICS_SESSION_KEY',randomBytes(32).toString('base64url'))
  h.operator.mockResolvedValue({ok:true,actor:'user:andre-fixture'})
  h.exchange.mockResolvedValue({accessToken:'fake-access',refreshToken:'fake-refresh'})
  h.identity.mockResolvedValue(undefined)
})
function callback(actor='user:andre-fixture'){
  const c=encodeSession(pixelOAuthConfig()!,'state',{actor,state:'fixture-state',value:'fixture-verifier',until:Date.now()+60000})
  return new NextRequest(url+'?code=fixture-code&state=fixture-state',{headers:{cookie:PIXEL_STATE_COOKIE+'='+c}})
}
it('denies cross-site and nonoperator connect requests',async()=>{
  const post=(o:string)=>new NextRequest(url,{method:'POST',headers:{origin:o},body:new URLSearchParams({action:'connect'})})
  expect((await POST(post('https://unrelated.invalid'))).status).toBe(403)
  h.operator.mockResolvedValue({ok:false})
  expect((await POST(post(origin))).status).toBe(403)
  expect(h.exchange).not.toHaveBeenCalled()
})
it('denies a different operator before token exchange',async()=>{
  expect((await GET(callback('user:other'))).headers.get('location')).toContain('state_invalid')
  expect(h.exchange).not.toHaveBeenCalled()
})
it('does not save a grant for another channel',async()=>{
  h.identity.mockRejectedValue(new Error('wrong_channel'))
  const res=await GET(callback())
  expect(res.headers.get('location')).toContain('wrong_channel')
  expect(res.cookies.get(PIXEL_GRANT_COOKIE)).toBeUndefined()
})
it('stores only an encrypted HttpOnly grant after channel verification',async()=>{
  const res=await GET(callback())
  expect(h.identity).toHaveBeenCalledWith('fake-access')
  const c=res.cookies.get(PIXEL_GRANT_COOKIE)!
  expect(c.httpOnly && c.secure).toBe(true)
  expect(c.value).not.toContain('fake-refresh')
  expect(res.headers.get('location')).toContain('connected')
})
