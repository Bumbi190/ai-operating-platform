import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { GET, POST } from '@/app/api/webhooks/instagram-the-prompt/route'
import { THE_PROMPT_COMMENT_PROJECT as PROJECT, THE_PROMPT_INSTAGRAM_ACCOUNT as ACCOUNT } from '@/lib/media/manual-instagram-comments'

const OTHER = '17849999999999999'
const SIGN = 'fixture-only-dedicated-instagram-signing'
const VERIFY = 'fixture-only-dedicated-instagram-verification'
const LEGACY = 'fixture-only-publisher-signing'
const mainComment = '17910000000000001'
const postId = '18020000000000001'
const mocks = vi.hoisted(() => ({ admin: vi.fn(), binding: vi.fn(), upsert: vi.fn(), select: vi.fn(), update: vi.fn(), eq: vi.fn(), is: vi.fn(), or: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mocks.admin }))
vi.mock('@/lib/media/social-bindings', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/media/social-bindings')>()),
  readActiveBinding: mocks.binding,
}))

const okBinding = { projectId: PROJECT, platform: 'instagram', blockedAt: null, externalAccountId: ACCOUNT, accountLabel: 'theprompt.news' }
const value = (extra: Record<string, unknown> = {}) => ({
  id: mainComment, text: 'Great video!', media: { id: postId }, from: { id: '999', username: 'test.visitor' }, ...extra,
})
const entry = (extra: Record<string, unknown> = {}, account = ACCOUNT, field = 'comments') =>
  ({ id: account, changes: [{ field, value: value(extra) }] })
const payload = (...entries: unknown[]) => ({ object: 'instagram', entry: entries })
function post(body: unknown, key: string | null = SIGN, alreadyRaw = false) {
  const raw = alreadyRaw ? String(body) : JSON.stringify(body)
  return POST(new Request('https://test.invalid/api/webhooks/instagram-the-prompt', {
    method: 'POST', headers: key ? { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', key).update(raw).digest('hex') } : {}, body: raw,
  }))
}
function get(verify: string) {
  const url = new URL('https://test.invalid/api/webhooks/instagram-the-prompt')
  url.search = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': verify, 'hub.challenge': 'fixture-success' }).toString()
  return GET(new Request(url))
}

describe('The Prompt dedicated Instagram intake', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_APP_SECRET', SIGN)
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_VERIFY_TOKEN', VERIFY)
    vi.stubEnv('META_APP_SECRET', LEGACY)
    vi.stubEnv('WEBHOOK_VERIFY_TOKEN', 'fixture-legacy-verify')
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', PROJECT)
    mocks.admin.mockReturnValue({ from: (table: string) => {
      expect(table).toBe('comment_replies')
      return { upsert: mocks.upsert, update: mocks.update }
    } })
    mocks.binding.mockResolvedValue({ ok: true, binding: okBinding })
    mocks.upsert.mockReturnValue({ select: mocks.select })
    mocks.select.mockResolvedValue({ data: [{ comment_id: mainComment }], error: null })
    const guarded = { eq: mocks.eq, is: mocks.is, or: mocks.or }
    mocks.update.mockReturnValue(guarded)
    mocks.eq.mockReturnValue(guarded)
    mocks.is.mockReturnValue(guarded)
    mocks.or.mockResolvedValue({ error: null })
  })
  afterEach(() => vi.unstubAllEnvs())
  it('only echoes the challenge for Comment Intake and disallows caching', async () => {
    expect(get('fixture-legacy-verify').status).toBe(403)
    const result = get(VERIFY)
    expect(result.status).toBe(200)
    expect(await result.text()).toBe('fixture-success')
    expect(result.headers.get('cache-control')).toBe('private, no-store')
  })
  it('rejects missing and publisher signatures before database access', async () => {
    expect((await post(payload(entry()), null)).status).toBe(401)
    expect((await post(payload(entry()), LEGACY)).status).toBe(401)
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it('does not fall back to the publisher secret if the intake secret is missing', async () => {
    vi.stubEnv('META_THE_PROMPT_WEBHOOK_APP_SECRET', '')
    expect((await post(payload(entry()), LEGACY)).status).toBe(503)
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it('rejects malformed signed JSON before looking up the account', async () => {
    expect((await post('{', SIGN, true)).status).toBe(400)
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it('only accepts top-level text comments for the signed exact account', async () => {
    for (const body of [
      { object: 'page', entry: [entry()] },
      payload(entry({}, OTHER)),
      payload(entry({}, ACCOUNT, 'messages')),
      payload(entry({}, ACCOUNT, 'live_comments')),
      payload(entry({ parent_id: '333' })),
      payload(entry({ text: '   ' })),
      payload(entry({ id: 17910000000000001 })),
      payload(entry({ from: { id: ACCOUNT, username: 'unknown' } })),
    ]) expect((await post(body)).status).toBe(200)
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it('does not fall back to an active binding for a different Instagram account', async () => {
    mocks.binding.mockResolvedValue({ ok: true, binding: { ...okBinding, externalAccountId: OTHER } })
    expect((await post(payload(entry()))).status).toBe(200)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })
  it('filters a comment by the verified username even if the scoped sender id is different', async () => {
    expect((await post(payload(entry({ from: { id: '888', username: 'ThePrompt.News' } })))).status).toBe(200)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })
  it('requires the same worker guard before accepting valid comments', async () => {
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', '11111111-1111-4111-8111-111111111111')
    expect((await post(payload(entry()))).status).toBe(503)
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it('inserts a signed Instagram comment once in the manual queue, never pending', async () => {
    const result = await post(payload(entry(), entry()))
    expect(result.status).toBe(200)
    expect(mocks.binding).toHaveBeenCalledWith(PROJECT, 'instagram', expect.anything())
    expect(mocks.upsert).toHaveBeenCalledWith([
      expect.objectContaining({ comment_id: mainComment, post_id: postId, platform: 'instagram',
        project_id: PROJECT, reply_status: 'manual_review', comment_text: 'Great video!' }),
    ], { onConflict: 'comment_id', ignoreDuplicates: true })
    expect(mocks.update).not.toHaveBeenCalled()
  })
  it('reconciles an existing row only if exact, unsent, pending and not in another project', async () => {
    mocks.select.mockResolvedValue({ data: [], error: null })
    expect((await post(payload(entry()))).status).toBe(200)
    expect(mocks.update).toHaveBeenCalledWith({ project_id: PROJECT, reply_status: 'manual_review' })
    expect(mocks.eq.mock.calls).toEqual([
      ['platform', 'instagram'], ['comment_id', mainComment], ['post_id', postId], ['reply_status', 'pending'],
    ])
    expect(mocks.is).toHaveBeenCalledWith('replied_at', null)
    expect(mocks.or).toHaveBeenCalledWith('project_id.is.null,project_id.eq.' + PROJECT)
  })
  it('lets Meta retry a binding, write or reconciliation failure', async () => {
    mocks.binding.mockResolvedValueOnce({ ok: false })
    expect((await post(payload(entry()))).status).toBe(503)
    mocks.select.mockResolvedValueOnce({ data: null, error: { code: 'fixture' } })
    expect((await post(payload(entry()))).status).toBe(503)
    mocks.select.mockResolvedValueOnce({ data: [], error: null })
    mocks.or.mockResolvedValueOnce({ error: { code: 'fixture' } })
    expect((await post(payload(entry()))).status).toBe(503)
  })
})
