import { beforeEach,describe,expect,it,vi } from 'vitest'
import {createHash} from 'node:crypto'
const f=vi.hoisted(()=>({rpc:vi.fn(),admin:vi.fn(),operator:vi.fn()}))
vi.mock('@/lib/supabase/admin',()=>({createAdminClient:()=>{f.admin();return{rpc:f.rpc}}}))
vi.mock('@/lib/auth/platform-operator',()=>({resolvePlatformOperator:f.operator}))
import { POST as redeem } from '@/app/api/vimelo-workspace/redeem/route'
import { POST as logout } from '@/app/api/vimelo-workspace/logout/route'
import { POST as issue } from '@/app/api/vimelo-workspace/invitations/route'
import { POST as revoke } from '@/app/api/vimelo-workspace/revoke/route'
import { resolveVimeloWorkspaceSession } from '@/lib/auth/vimelo-scoped-server'
const URL='https://app.omniraos.se'
const OWNER='11111111-1111-4111-8111-111111111111', MEMBER='22222222-2222-4222-8222-222222222222', PROJECT='33333333-3333-4333-8333-333333333333'
const RAW='a'.repeat(43), hash=(x:string)=>createHash('sha256').update(x).digest('hex')
const expiry=()=>new Date(Date.now()+3600_000).toISOString()
const req=(path:string,b:unknown,origin=URL,cookie?:string)=>new Request(URL+path,{method:'POST',headers:{origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin',...(cookie?{cookie}:{} )},body:JSON.stringify(b)})
const cookie='__Host-vimelo-workspace='+RAW
beforeEach(()=>{
  vi.resetAllMocks()
  process.env.OMNIRA_VIMELO_SCOPED_ACCESS_ENABLED='true'
  process.env.OMNIRA_VIMELO_SCOPED_INVITES_ENABLED='true'
  process.env.VIMELO_WEEKLY_LEADS_ENABLED='true'
  f.operator.mockResolvedValue({ok:true,userId:OWNER,email:'owner@fixture.test'})
})
describe('service-only scoped VIMELO HTTP entry points',()=>{
 it('starts disabled; rejected requests do not create an admin client or call the DB',async()=>{
   delete process.env.OMNIRA_VIMELO_SCOPED_ACCESS_ENABLED
   expect((await redeem(req('/api/vimelo-workspace/redeem',{token:RAW}))).status).toBe(503)
   expect((await issue(req('/api/vimelo-workspace/invitations',{email:'guest@fixture.test',displayName:'Guest'}))).status).toBe(503)
   expect(f.admin).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalled()
 })
 it('rejects cross-origin, wrong content type, extra fields, malformed and oversized JSON before admin service',async()=>{
   for (const r of [
     req('/api/vimelo-workspace/redeem',{token:RAW},'https://evil.fixture.test'),
     req('/api/vimelo-workspace/redeem',{token:RAW,project:PROJECT}),
     req('/api/vimelo-workspace/redeem',{token:'bad'}),
     req('/api/vimelo-workspace/redeem',{token:'a'.repeat(2048)}),
     new Request(URL+'/api/vimelo-workspace/redeem',{method:'POST',headers:{origin:URL,'Content-Type':'text/plain'},body:RAW}),
   ]) expect((await redeem(r)).status).toBeGreaterThanOrEqual(400)
   expect(f.admin).not.toHaveBeenCalled()
 })
 it('redeems exactly once through service RPC and returns secure opaque cookie (not token, project, or owner in body)',async()=>{
   f.rpc.mockResolvedValue({data:{ok:true,expiresAt:expiry()},error:null})
   const r=await redeem(req('/api/vimelo-workspace/redeem',{token:RAW}))
   expect(r.status).toBe(200)
   const result=await r.json();expect(result).toEqual({ok:true})
   const c=r.headers.get('set-cookie')??''
   expect(c).toMatch(/^__Host-vimelo-workspace=[A-Za-z0-9_-]{43};/)
   expect(c).toContain('Path=/');expect(c).toContain('Secure');expect(c).toContain('HttpOnly');expect(c.toLowerCase()).toContain('samesite=strict')
   expect(c).not.toContain('Domain=')
   const session=c.match(/^__Host-vimelo-workspace=([^;]+)/)![1]
   expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_redeem',{p_invite_hash:hash(RAW),p_session_hash:hash(session)})
   expect(session).not.toBe(RAW)
   expect(r.headers.get('cache-control')).toBe('private, no-store');expect(r.headers.get('referrer-policy')).toBe('no-referrer')
   f.rpc.mockResolvedValue({data:{ok:false},error:null})
   const denied=await redeem(req('/api/vimelo-workspace/redeem',{token:RAW}))
   expect(denied.status).toBe(403);expect(denied.headers.get('set-cookie')).toBeNull()
 })
 it('returns generic failure on unavailable DB, missing/malformed expiry or rate limit; never issues cookie',async()=>{
   for(const [data,error,status] of [[null,{message:RAW},503],[{ok:true,expiresAt:'bad'},null,503],[{ok:false,rateLimited:true},null,429]] as const) {
     f.rpc.mockResolvedValue({data,error})
     const r=await redeem(req('/api/vimelo-workspace/redeem',{token:RAW}))
     expect(r.status).toBe(status);expect(r.headers.get('set-cookie')).toBeNull();expect(await r.text()).not.toContain(RAW)
   }
 })
 it('owner invite rejects forged role/project and does not send anything itself',async()=>{
   f.operator.mockResolvedValue({ok:false,reason:'not_platform_operator'})
   const r=await issue(req('/api/vimelo-workspace/invitations',{email:'guest@fixture.test',displayName:'Guest'}))
   expect(r.status).toBe(403);expect(f.admin).not.toHaveBeenCalled()
   f.operator.mockResolvedValue({ok:true,userId:OWNER,email:'owner@fixture.test'})
   expect((await issue(req('/api/vimelo-workspace/invitations',{email:'guest@fixture.test',displayName:'Guest',project:PROJECT}))).status).toBe(400)
   expect((await issue(req('/api/vimelo-workspace/invitations',{email:'owner@fixture.test',displayName:'Guest'}))).status).toBe(400)
   expect(f.admin).not.toHaveBeenCalled()
 })
 it('owner invitation returns a fragment-only capability and hash is the only token sent to database',async()=>{
   f.rpc.mockResolvedValue({data:{ok:true,memberId:MEMBER,expiresAt:expiry()},error:null})
   const r=await issue(req('/api/vimelo-workspace/invitations',{email:' Guest@fixture.test ',displayName:'Guest'}))
   expect(r.status).toBe(201)
   const body=await r.json(),u=new globalThis.URL(body.inviteUrl)
   expect(u.origin).toBe(URL);expect(u.pathname).toBe('/vimelo-workspace');expect(u.search).toBe('')
   const token=new URLSearchParams(u.hash.slice(1)).get('invite')!
   expect(token).toMatch(/^[a-zA-Z0-9_-]{43}$/)
   expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_issue',{p_owner:OWNER,p_email:'guest@fixture.test',p_display_name:'Guest',p_invite_hash:hash(token)})
 })
 it('revokes only via owner authority and exact member id',async()=>{
   f.operator.mockResolvedValue({ok:false})
   expect((await revoke(req('/api/vimelo-workspace/revoke',{memberId:MEMBER}))).status).toBe(403)
   expect(f.rpc).not.toHaveBeenCalled()
   f.operator.mockResolvedValue({ok:true,userId:OWNER,email:'owner@fixture.test'})
   expect((await revoke(req('/api/vimelo-workspace/revoke',{memberId:MEMBER,ownerId:OWNER}))).status).toBe(400)
   f.rpc.mockResolvedValue({data:{ok:true},error:null})
   expect((await revoke(req('/api/vimelo-workspace/revoke',{memberId:MEMBER}))).status).toBe(200)
   expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_revoke',{p_owner:OWNER,p_member_id:MEMBER})
 })
 it('freshly validates scope with opaque cookie each request; validates shape and never uses caller owner/role',async()=>{
   f.rpc.mockResolvedValue({data:{ok:true,memberId:MEMBER,ownerId:OWNER,projectId:PROJECT,displayName:'Guest',expiresAt:expiry()},error:null})
   const scope=await resolveVimeloWorkspaceSession(RAW)
   expect(scope).toMatchObject({memberId:MEMBER,ownerId:OWNER,projectId:PROJECT,displayName:'Guest',sessionDigest:hash(RAW)})
   expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_session',{p_session_hash:hash(RAW)})
   f.rpc.mockResolvedValue({data:{ok:false},error:null})
   expect(await resolveVimeloWorkspaceSession(RAW)).toBeNull()
   expect(f.rpc).toHaveBeenCalledTimes(2)
   expect(await resolveVimeloWorkspaceSession('bad')).toBeNull()
   expect(f.rpc).toHaveBeenCalledTimes(2)
 })
 it('logout requires same origin and revokes hashed server session then clears cookie',async()=>{
   expect((await logout(req('/api/vimelo-workspace/logout',{},'https://evil.fixture.test',cookie))).status).toBe(403)
   expect(f.rpc).not.toHaveBeenCalled()
   f.rpc.mockResolvedValue({data:{ok:true},error:null})
   const r=await logout(req('/api/vimelo-workspace/logout',{},URL,cookie))
   expect(r.status).toBe(200);expect(f.rpc).toHaveBeenCalledWith('vimelo_scope_logout',{p_session_hash:hash(RAW)})
   expect(r.headers.get('set-cookie')).toMatch(/Max-Age=0/i)
 })
})
