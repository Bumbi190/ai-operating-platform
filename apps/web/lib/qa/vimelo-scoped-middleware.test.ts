import { NextRequest } from 'next/server'
import { describe,it,expect,vi,beforeEach } from 'vitest'
const auth = vi.hoisted(()=>({getUser:vi.fn(async()=>({data:{user:null}})),create:vi.fn()}))
vi.mock('@supabase/ssr',()=>({createServerClient:()=>{auth.create();return {auth:{getUser:auth.getUser}}}}))
import { middleware } from '@/middleware'
const origin='https://app.omniraos.se'
const cookie='__Host-vimelo-workspace='+'A'.repeat(43)
const req=(p:string,m='GET',guest=true)=>new NextRequest(origin+p,{method:m,headers:guest?{cookie}:undefined})
beforeEach(()=>{auth.create.mockClear();auth.getUser.mockClear()})
describe('opaque VIMELO workspace exact middleware isolation',()=>{
 it('permits the independent access page and precisely POST redemption/logout without touching shared Supabase auth',async()=>{
   for (const [p,m] of [['/vimelo-workspace','GET'],['/vimelo-workspace','HEAD'],['/api/vimelo-workspace/redeem','POST'],['/api/vimelo-workspace/logout','POST'],['/api/vimelo-workspace/weekly-leads','POST'],['/api/vimelo-workspace/weekly-leads/history','POST']]) {
     expect((await middleware(req(p,m))).status).toBe(200)
     expect((await middleware(req(p,m,false))).status).toBe(200)
   }
   expect(auth.create).not.toHaveBeenCalled()
 })
 it('denies privileged, owner-only, and adjacent API paths even with a scoped cookie',async()=>{
   for(const p of ['/api/projects','/api/organization/projects','/api/atlas/voice-pilot/stream','/api/atlas/voice-pilot/speech','/api/organization/invitations','/api/vimelo-workspace/invitations','/api/vimelo-workspace/revoke','/api/vimelo/weekly-leads','/api/vimelo-workspace/worklist','/api/vimelo-workspace/redeem/x','/api/sales/send','/api/calendar','/api/settings']) {
     expect((await middleware(req(p,'GET'))).status,p).toBe(403)
     expect((await middleware(req(p,'POST'))).status,p).toBe(403)
   }
   expect(auth.create).not.toHaveBeenCalled()
 })
 it('rejects incorrect methods and never lets a guest enter other platform pages or auth callback',async()=>{
   for(const [p,m] of [['/api/vimelo-workspace/redeem','GET'],['/api/vimelo-workspace/logout','GET'],['/api/vimelo-workspace/weekly-leads','GET'],['/api/vimelo-workspace/weekly-leads/history','GET'],['/api/vimelo-workspace/redeem','DELETE'],['/vimelo-workspace','POST']]) {
     expect((await middleware(req(p,m))).status).toBe(403)
   }
   for(const p of ['/dashboard','/projects/gainpilot','/projects/vimelo','/organization','/atlas','/auth/callback','/login','/update-password','/privacy','/vimelo-workspace/extra']) {
     const r=await middleware(req(p+'?next=/dashboard'));expect(r.status,p).toBe(307)
     expect(r.headers.get('location')).toBe(origin+'/vimelo-workspace')
   }
   expect(auth.create).not.toHaveBeenCalled()
 })
})
