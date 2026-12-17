import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { GET, POST } from '@/app/api/webhooks/facebook-the-prompt/route'

const PROJECT = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
const PAGE = '1138612202672850'
const OTHER = '999999999999999'
const SIGN = 'fixture-only-not-a-real-credential'
const CHALLENGE = 'fixture-only-webhook-check'
const mock = vi.hoisted(() => ({ upsert: vi.fn(), binding: vi.fn(), admin: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({createAdminClient: mock.admin}))
vi.mock('@/lib/media/social-bindings', () => ({readActiveBinding: mock.binding}))

const okBinding = {projectId: PROJECT, platform:'facebook',externalAccountId:PAGE,blockedAt:null}
const makeEntry = (page = PAGE, extra: Record<string,unknown> = {}, field = 'feed') => ({
  id: page, changes: [{ field, value: {item:'comment',verb:'add',comment_id:'post_comment_1',post_id:'post_1',message:'Syntetisk kommentar',from:{id:'another-person',name:'Testperson'},...extra}}],
})
const payload = (...entry: unknown[]) => ({object:'page',entry})
function post(body: unknown, signed=true, witness=SIGN) {
  const raw=JSON.stringify(body)
  return POST(new Request('https://test.invalid/api/webhooks/facebook-the-prompt',{method:'POST',
    headers:signed?{'x-hub-signature-256':'sha256='+createHmac('sha256',witness).update(raw).digest('hex')}:undefined, body:raw}))
}
function get(verify: string) {
  const u = new URL('https://test.invalid/api/webhooks/facebook-the-prompt')
  u.search = new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':verify,'hub.challenge':'789'}).toString()
  return GET(new Request(u))
}

describe('isolated The Prompt Facebook review receiver',()=>{
  beforeEach(()=>{
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_APP_SECRET',SIGN)
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_VERIFY_TOKEN',CHALLENGE)
    vi.resetAllMocks()
    mock.admin.mockReturnValue({from: (name:string)=>{expect(name).toBe('comment_replies'); return {upsert:mock.upsert}}})
    mock.binding.mockResolvedValue({ok:true,binding:okBinding})
    mock.upsert.mockResolvedValue({error:null})
  })
  afterEach(()=>vi.unstubAllEnvs())
  it('only echoes the challenge for the dedicated verify token',async()=>{
    expect((await get('wrong')).status).toBe(403)
    expect(await (await get(CHALLENGE)).text()).toBe('789')
    expect(mock.admin).not.toHaveBeenCalled()
  })
  it('never falls back to the publishing app verification secret', async () => {
    vi.stubEnv('WEBHOOK_VERIFY_TOKEN','fixture-original-verify')
    expect((await get('fixture-original-verify')).status).toBe(403)
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_VERIFY_TOKEN',undefined)
    expect((await get('fixture-original-verify')).status).toBe(403)
    expect(mock.admin).not.toHaveBeenCalled()
  })

  it('rejects publishing-app signatures even when both app secrets exist', async () => {
    const publishingFixture = 'fixture-original-publisher-not-a-real-credential'
    vi.stubEnv('META_APP_SECRET',publishingFixture)
    expect((await post(payload(makeEntry()),true,publishingFixture)).status).toBe(401)
    expect(mock.admin).not.toHaveBeenCalled()
    expect((await post(payload(makeEntry()))).status).toBe(200)
    expect(mock.upsert).toHaveBeenCalledTimes(1)
  })

  it('fails closed if the dedicated app signing secret is missing', async () => {
    vi.stubEnv('META_APP_SECRET',SIGN)
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_APP_SECRET',undefined)
    expect((await post(payload(makeEntry()))).status).toBe(503)
    expect(mock.admin).not.toHaveBeenCalled()
  })
  it('rejects unsigned events without observing a binding or queue',async()=>{
    expect((await post(payload(makeEntry()),false)).status).toBe(401)
    expect(mock.admin).not.toHaveBeenCalled()
    expect(mock.upsert).not.toHaveBeenCalled()
  })
  it('does not access DB for other pages or Instagram events',async()=>{
    expect((await post(payload(makeEntry(OTHER)))).status).toBe(200)
    expect((await post({object:'instagram',entry:[makeEntry()]})).status).toBe(200)
    expect(mock.admin).not.toHaveBeenCalled()
  })
  it('queues only the exact page as manual review, and deduplicates',async()=>{
    const r=await post(payload(makeEntry(OTHER),makeEntry(),makeEntry()))
    expect(r.status).toBe(200)
    expect(mock.binding).toHaveBeenCalledWith(PROJECT,'facebook',expect.any(Object))
    expect(mock.upsert).toHaveBeenCalledTimes(1)
    expect(mock.upsert).toHaveBeenCalledWith([expect.objectContaining({project_id:PROJECT,platform:'facebook',comment_id:'post_comment_1',reply_status:'manual_review'})],
      {onConflict:'comment_id',ignoreDuplicates:true})
  })
  it('ignores self-replies, nested comments, edited comments, non-feed and non-comments',async()=>{
    const r=await post(payload(makeEntry(PAGE,{from:{id:PAGE}}),makeEntry(PAGE,{parent_id:'post_c1'}),makeEntry(PAGE,{verb:'edited'}),makeEntry(PAGE,{},'photos'),makeEntry(PAGE,{item:'reaction'})))
    expect(r.status).toBe(200)
    expect(mock.admin).not.toHaveBeenCalled()
  })
  it('fails closed if the verified binding points to another project or page',async()=>{
    mock.binding.mockResolvedValueOnce({ok:true,binding:{...okBinding,externalAccountId:OTHER}})
    expect((await post(payload(makeEntry()))).status).toBe(200)
    mock.binding.mockResolvedValueOnce({ok:true,binding:{...okBinding,projectId:'11111111-1111-4111-8111-111111111111'}})
    expect((await post(payload(makeEntry()))).status).toBe(200)
    expect(mock.upsert).not.toHaveBeenCalled()
  })
  it('fails closed on unavailable binding and retries on a write failure',async()=>{
    mock.binding.mockResolvedValueOnce({ok:false})
    expect((await post(payload(makeEntry()))).status).toBe(503)
    expect(mock.upsert).not.toHaveBeenCalled()
    mock.upsert.mockResolvedValueOnce({error:{code:'fixture_db_error'}})
    expect((await post(payload(makeEntry()))).status).toBe(503)
  })
  it('locks the auto-reply selection to pending, not manual_review',()=>{
    const worker = readFileSync('app/api/media/cron/reply-comments/route.ts','utf8')
    expect(worker).toContain(".eq('reply_status', 'pending')")
  })
})
