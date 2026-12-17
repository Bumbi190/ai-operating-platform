import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  member: null as null | { role: string; revoked_at: string | null },
  error: null as null | { message: string },
  owns: false,
}))
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => table === 'omnira_organization_memberships'
          ? { maybeSingle: async () => ({ data: state.member, error: state.error }) }
          : { limit: async () => ({ data: state.owns ? [{ id: 'p1' }] : [], error: null }) },
      }),
    }),
  }),
}))
import { middleware } from '@/middleware'
function req(path: string, method = 'GET') { return new NextRequest(new URL(path, 'https://app.omniraos.se'), { method }) }
beforeEach(() => {
  state.user = { id: 'viewer' }
  state.member = { role: 'collaborator', revoked_at: null }
  state.error = null
  state.owns = false
})
describe('collaborator middleware HTTP isolation', () => {
  it('redirects a collaborator away from Atlas', async () => {
    const response = await middleware(req('/atlas'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('https://app.omniraos.se/organization/atlas')
  })
  it('rejects direct access to legacy privileged APIs', async () => {
    const response = await middleware(req('/api/chat'))
    expect(response.status).toBe(403)
  })
  it('allows only the scoped organization project directory API', async () => {
    const response = await middleware(req('/api/organization/projects'))
    expect(response.status).toBe(200)
  })
  it('only opens precisely scoped Handlarborsen workflow draft and metadata methods', async () => {
    const p = '/api/organization/projects/handlarborsen/workflows'
    const workflowId = '11111111-1111-4111-8111-111111111111'
    expect((await middleware(req(p, 'GET'))).status).toBe(200)
    expect((await middleware(req(p, 'POST'))).status).toBe(200)
    expect((await middleware(req(p, 'DELETE'))).status).toBe(403)
    expect((await middleware(req(p + '/' + workflowId, 'PATCH'))).status).toBe(200)
    expect((await middleware(req(p + '/' + workflowId, 'DELETE'))).status).toBe(403)
    expect((await middleware(req('/api/organization/projects/familje-stunden/workflows', 'POST'))).status).toBe(403)
    expect((await middleware(req('/api/organization/projects/familje-stunden/workflows/' + workflowId, 'PATCH'))).status).toBe(403)
    expect((await middleware(req('/api/projects/handlarborsen/workflows', 'POST'))).status).toBe(403)
  })
  it('allows only the four audited Handlarbörsen competitor POST routes', async () => {
    const base = '/api/organization/projects/handlarborsen/competitors/'
    for (const suffix of ['candidates', 'history', 'reviews', 'inbox']) {
      expect((await middleware(req(base + suffix, 'POST'))).status).toBe(200)
      expect((await middleware(req(base + suffix, 'GET'))).status).toBe(suffix === 'inbox' ? 200 : 403)
      expect((await middleware(req(base + suffix, 'PUT'))).status).toBe(403)
      expect((await middleware(req(base + suffix + '/extra', 'POST'))).status).toBe(403)
      expect((await middleware(req('/api/organization/projects/another/competitors/' + suffix, 'POST'))).status).toBe(403)
      expect((await middleware(req('/api/projects/handlarborsen/competitors/' + suffix, 'POST'))).status).toBe(403)
    }
    state.member = { role: 'collaborator', revoked_at: '2026-10-17T10:00:00Z' }
    expect((await middleware(req(base + 'reviews', 'POST'))).status).toBe(403)
  })
  it('opens only the personal inbox GET and denies revoked or neighboring routes', async () => {
    const p='/api/organization/projects/handlarborsen/competitors/inbox'
    expect((await middleware(req(p))).status).toBe(200)
    for(const path of [p+'/extra','/api/projects/handlarborsen/competitors/inbox',
      '/api/organization/projects/another/competitors/inbox']) {
      expect((await middleware(req(path))).status).toBe(403)
    }
    for(const method of ['PATCH','PUT','DELETE','HEAD']) expect((await middleware(req(p,method))).status).toBe(403)
    state.member={role:'collaborator',revoked_at:'2026-10-17T17:40:00Z'}
    expect((await middleware(req(p))).status).toBe(403)
  })
  it('admits only the collaborator tool-free Atlas POST endpoint', async () => {
    expect((await middleware(req('/organization/atlas'))).status).toBe(200)
    expect((await middleware(req('/api/organization/atlas', 'POST'))).status).toBe(200)
    expect((await middleware(req('/api/organization/atlas', 'GET'))).status).toBe(403)
    expect((await middleware(req('/api/chat', 'POST'))).status).toBe(403)
    expect((await middleware(req('/projects/handlarborsen'))).headers.get('location'))
      .toBe('https://app.omniraos.se/organization/projects/handlarborsen')
  })
  it('allows audited read-only Office and shared-calendar pages, never owner calendar APIs', async () => {
    expect((await middleware(req('/organization/office'))).status).toBe(200)
    expect((await middleware(req('/organization/calendar'))).status).toBe(200)
    expect((await middleware(req('/atlas/office'))).headers.get('location'))
      .toBe('https://app.omniraos.se/organization')
    expect((await middleware(req('/atlas/office/connect'))).status).toBe(403)
    expect((await middleware(req('/api/calendar'))).status).toBe(403)
    expect((await middleware(req('/api/calendar', 'POST'))).status).toBe(403)
    expect((await middleware(req('/api/calendar/decisions', 'POST'))).status).toBe(403)
    state.member = { role: 'collaborator', revoked_at: '2026-11-13T12:00:00Z' }
    expect((await middleware(req('/organization/office'))).status).toBe(403)
    expect((await middleware(req('/organization/calendar'))).status).toBe(403)
  })
  it('rejects revoked collaborators even on allowed endpoints', async () => {
    state.member = { role: 'collaborator', revoked_at: '2026-10-13T20:00:00Z' }
    expect((await middleware(req('/api/organization/projects'))).status).toBe(403)
    expect((await middleware(req('/atlas'))).status).toBe(403)
  })
  it('does not allow unknown users into legacy Atlas on membership lookup failures', async () => {
    state.member = null
    state.error = { message: 'temporarily unavailable' }
    expect((await middleware(req('/atlas'))).headers.get('location')).toBe('https://app.omniraos.se/organization')
    expect((await middleware(req('/api/chat'))).status).toBe(403)
  })
  it('keeps owner workflow Office routes available while denying collaborator grants', async () => {
    const connect = '/atlas/office/connect'
    const create = '/api/atlas/office/visits/workflow'
    expect((await middleware(req(connect))).status).toBe(403)
    expect((await middleware(req(create, 'POST'))).status).toBe(403)
    state.member = null
    state.owns = true
    expect((await middleware(req(connect))).status).toBe(200)
    expect((await middleware(req(create, 'POST'))).status).toBe(200)
  })
  it('keeps legacy project owners operating during migration', async () => {
    state.member = null
    state.owns = true
    expect((await middleware(req('/atlas'))).status).toBe(200)
  })
})

it('opens only the dealer pilot read paths for anonymous visitors',async()=>{
 state.user=null
 for(const p of ['/bilhandlare','/bilhandlare/bilhall','/bilhandlare/bilhall/assets/reel.0123456789abcdef.mp4','/bilhandlare/assets/3d/'+'a'.repeat(64)+'.glb']){
  expect((await middleware(req(p,'GET'))).status).toBe(200)
  expect((await middleware(req(p,'HEAD'))).status).toBe(200)
 }
 for(const p of ['/build/demo-motors/cinematic','/build/demo-motors/cinematic/assets/private.mp4','/bilhandlare/admin','/bilhandlare-other']){
  expect((await middleware(req(p))).headers.get('location')).toContain('/login')
 }
 expect((await middleware(req('/bilhandlare','POST'))).headers.get('location')).toContain('/login')
})
