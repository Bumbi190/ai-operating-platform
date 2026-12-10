import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/atlas/support/instagram-import/route'
import { THE_PROMPT_COMMENT_PROJECT as PROJECT } from '@/lib/media/manual-instagram-comments'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ORIGIN = 'https://atlas.test'
const input = {
  postUrl: 'https://instagram.com/reel/Abc_123/?igsh=discard-me',
  commentText: '  Is this available in English?  ',
  commenter: '@example.person',
}
const db = vi.hoisted(() => ({
  session: vi.fn(), admin: vi.fn(), user: vi.fn(), project: vi.fn(),
  filter: vi.fn(), upsert: vi.fn(), inserted: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: db.session }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: db.admin }))

function submit(body: unknown = input, origin = ORIGIN) {
  return POST(new Request(ORIGIN + '/api/atlas/support/instagram-import', {
    method: 'POST', headers: { origin, host: 'atlas.test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

describe('manual Instagram import from Atlas support', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', PROJECT)
    db.user.mockResolvedValue({ data: { user: { id: OWNER } }, error: null })
    db.project.mockResolvedValue({ data: { id: PROJECT }, error: null })
    const query = { eq: db.filter, maybeSingle: db.project }
    db.filter.mockReturnValue(query)
    db.session.mockReturnValue({
      auth: { getUser: db.user },
      from: (table: string) => {
        expect(table).toBe('projects')
        return { select: () => query }
      },
    })
    db.admin.mockReturnValue({ from: (table: string) => {
      expect(table).toBe('comment_replies')
      return { upsert: db.upsert }
    } })
    db.upsert.mockReturnValue({ select: db.inserted })
    db.inserted.mockResolvedValue({ data: [{ id: 'imported-row' }], error: null })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('only writes an owner-authorized Instagram row for manual review with no platform dispatch ID', async () => {
    const response = await submit()
    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({ status: 'imported' })
    expect(db.filter.mock.calls).toEqual([['id', PROJECT], ['owner_id', OWNER]])
    expect(db.upsert).toHaveBeenCalledOnce()
    const [row, conflict] = db.upsert.mock.calls[0]
    expect(row).toEqual({
      project_id: PROJECT, platform: 'instagram', reply_status: 'manual_review',
      post_id: 'manual_instagram_reel_Abc_123', commenter_name: 'example.person',
      comment_text: 'Is this available in English?',
      comment_id: expect.stringMatching(/^manual_instagram_[0-9a-f]{64}$/),
    })
    expect(conflict).toEqual({ onConflict: 'comment_id', ignoreDuplicates: true })
  })

  it('deduplicates retries and tracking-link variants without updating an existing row', async () => {
    await submit()
    db.inserted.mockResolvedValueOnce({ data: [], error: null })
    const retry = await submit({
      ...input, postUrl: 'https://www.instagram.com/reel/Abc_123/#ignored', commenter: 'EXAMPLE.person',
    })
    expect(retry.status).toBe(200)
    expect(await retry.json()).toEqual({ status: 'already_imported' })
    expect(db.upsert.mock.calls[1][0].comment_id).toBe(db.upsert.mock.calls[0][0].comment_id)
  })

  it('distinguishes comments with identical text if their comment links identify different comments', async () => {
    await submit({ ...input, postUrl: 'https://www.instagram.com/p/Abc_123/?comment_id=1234' })
    await submit({ ...input, postUrl: 'https://www.instagram.com/p/Abc_123/?comment_id=1235' })
    expect(db.upsert.mock.calls[1][0].comment_id).not.toBe(db.upsert.mock.calls[0][0].comment_id)
  })

  it('rejects cross-origin calls, unauthenticated callers and other project owners before service access', async () => {
    expect((await submit(input, 'https://unrelated.test')).status).toBe(403)
    expect(db.session).not.toHaveBeenCalled()
    db.user.mockResolvedValueOnce({ data: { user: null }, error: null })
    expect((await submit()).status).toBe(401)
    db.project.mockResolvedValueOnce({ data: null, error: null })
    expect((await submit()).status).toBe(404)
    expect(db.admin).not.toHaveBeenCalled()
  })

  it('refuses other platforms, unsafe links, supplied authority, and blank or oversized input', async () => {
    for (const body of [
      { ...input, postUrl: 'https://www.instagram.com.other.test/p/Abc_123/' },
      { ...input, postUrl: 'https://instagram.com:444/p/Abc_123/' },
      { ...input, postUrl: 'https://instagram.com/theprompt.news/' },
      { ...input, platform: 'facebook' }, { ...input, reply_status: 'pending' },
      { ...input, project_id: 'other' }, { ...input, commentText: '    ' },
      { ...input, commentText: 'z'.repeat(1001) }, { ...input, commenter: 'not/a/handle' },
    ]) expect((await submit(body)).status).toBe(400)
    expect(db.admin).not.toHaveBeenCalled()
  })

  it('fails closed when the Instagram manual-review flag or project lookup is unavailable', async () => {
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', 'unrelated')
    expect((await submit()).status).toBe(404)
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', PROJECT)
    db.project.mockResolvedValueOnce({ data: null, error: { message: 'internal details' } })
    const response = await submit()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ status: 'unavailable' })
    expect(db.admin).not.toHaveBeenCalled()
  })

  it('does not acknowledge an import when the queue write fails', async () => {
    db.inserted.mockResolvedValueOnce({ data: null, error: { message: 'internal details' } })
    const response = await submit()
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ status: 'unavailable' })
  })
})
