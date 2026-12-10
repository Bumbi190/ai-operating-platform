import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/media/cron/sync-the-prompt-instagram-comments/route'
import { THE_PROMPT_COMMENT_PROJECT as PROJECT, THE_PROMPT_INSTAGRAM_ACCOUNT as ACCOUNT } from '@/lib/media/manual-instagram-comments'

const MEDIA = '18020000000000001'
const ZERO = '18020000000000002'
const COMMENT = '17910000000000001'
const OWN = '17910000000000002'
const RESPONSE = { id: COMMENT, text: 'Does this apply to Europe?', username: 'test.visitor' }
const INSPECT = vi.hoisted(() => ({ bind: vi.fn(), admin: vi.fn(), upsert: vi.fn(), fetch: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: INSPECT.admin }))
vi.mock('@/lib/media/social-bindings', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/media/social-bindings')>(), readActiveBinding: INSPECT.bind,
}))

function run(token = 'fixture-cron') {
  return GET(new Request('https://atlas.test/api/media/cron/sync-the-prompt-instagram-comments', {
    headers: { authorization: 'Bearer ' + token },
  }))
}

function graph(rows: unknown[], paging?: unknown) {
  return Response.json({ data: rows, paging })
}

describe('isolated The Prompt automatic Instagram intake', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('CRON_SECRET', 'fixture-cron')
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', PROJECT)
    vi.stubEnv('META_THE_PROMPT_IG_COMMENT_READ_TOKEN', 'fixture-ig-reader')
    vi.stubGlobal('fetch', INSPECT.fetch)
    INSPECT.admin.mockReturnValue({ from: (table: string) => {
      expect(table).toBe('comment_replies')
      return { upsert: INSPECT.upsert }
    } })
    INSPECT.bind.mockResolvedValue({
      ok: true, binding: { projectId: PROJECT, platform: 'instagram', blockedAt: null, externalAccountId: ACCOUNT },
    })
    INSPECT.upsert.mockResolvedValue({ error: null, count: 1 })
    INSPECT.fetch.mockImplementation(async (input: string | URL, init: RequestInit) => {
      const url = new URL(input)
      expect(url.origin).toBe('https://graph.facebook.com')
      expect(init.method).toBe('GET')
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer fixture-ig-reader')
      expect(url.searchParams.has('access_token')).toBe(false)
      if (url.pathname.endsWith('/me/assigned_instagram_accounts')) {
        return graph([{ id: ACCOUNT, username: 'theprompt.news' }])
      }
      if (url.pathname.endsWith('/' + ACCOUNT + '/media')) {
        return graph([{ id: MEDIA, comments_count: 2 }, { id: ZERO, comments_count: 0 }])
      }
      if (url.pathname.endsWith('/' + MEDIA + '/comments')) {
        return graph([RESPONSE, { id: OWN, text: 'Our reply', username: 'ThePrompt.News' }, RESPONSE])
      }
      throw new Error('Unexpected request')
    })
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('finds a comment without any supplied post URL and inserts it only for manual review', async () => {
    const result = await run()
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ status: 'ok', found: 1, imported: 1 })
    expect(INSPECT.fetch).toHaveBeenCalledTimes(3)
    expect(INSPECT.upsert).toHaveBeenCalledTimes(1)
    expect(INSPECT.upsert).toHaveBeenCalledWith([{
      comment_id: COMMENT, post_id: MEDIA, commenter_name: 'test.visitor', comment_text: RESPONSE.text,
      reply_status: 'manual_review', project_id: PROJECT, platform: 'instagram',
    }], { onConflict: 'comment_id', ignoreDuplicates: true, count: 'exact' })
  })

  it('starts no provider work without scheduler auth, dedicated credential and the manual-review guard', async () => {
    expect((await run('other')).status).toBe(401)
    vi.stubEnv('META_THE_PROMPT_IG_COMMENT_READ_TOKEN', '')
    expect((await run()).status).toBe(503)
    vi.stubEnv('META_THE_PROMPT_IG_COMMENT_READ_TOKEN', 'fixture-ig-reader')
    vi.stubEnv('ATLAS_MANUAL_INSTAGRAM_PROJECT_IDS', '')
    expect((await run()).status).toBe(503)
    expect(INSPECT.fetch).not.toHaveBeenCalled()
    expect(INSPECT.admin).not.toHaveBeenCalled()
  })

  it('blocks absent, foreign or restricted bindings before accessing Meta', async () => {
    INSPECT.bind.mockResolvedValueOnce({ ok: true, binding: null })
    expect((await run()).status).toBe(503)
    INSPECT.bind.mockResolvedValueOnce({ ok: true, binding: { projectId: PROJECT, platform: 'instagram', externalAccountId: '5' } })
    expect((await run()).status).toBe(503)
    INSPECT.bind.mockResolvedValueOnce({ ok: true, binding: { projectId: PROJECT, platform: 'instagram', externalAccountId: ACCOUNT, blockedAt: '2026-01-01' } })
    expect((await run()).status).toBe(503)
    expect(INSPECT.fetch).not.toHaveBeenCalled()
  })

  it('does not use a credential that only has access to a different account', async () => {
    INSPECT.fetch.mockResolvedValueOnce(graph([{ id: '123456789', username: 'theprompt.news' }]))
    expect((await run()).status).toBe(503)
    expect(INSPECT.fetch).toHaveBeenCalledTimes(1)
    expect(INSPECT.upsert).not.toHaveBeenCalled()
  })

  it('handles a successful empty result without creating records or reporting an error', async () => {
    INSPECT.fetch.mockResolvedValueOnce(graph([{ id: ACCOUNT, username: 'theprompt.news' }]))
      .mockResolvedValueOnce(graph([{ id: MEDIA, comments_count: 0 }]))
    const response = await run()
    expect(await response.json()).toMatchObject({ status: 'ok', found: 0, imported: 0 })
    expect(INSPECT.upsert).not.toHaveBeenCalled()
  })

  it('only uses a bounded cursor on the same Instagram resource for comment pagination', async () => {
    INSPECT.fetch.mockResolvedValueOnce(graph([{ id: ACCOUNT, username: 'theprompt.news' }]))
      .mockResolvedValueOnce(graph([{ id: MEDIA, comments_count: 70 }]))
      .mockResolvedValueOnce(graph([RESPONSE], { next: 'https://other.invalid/', cursors: { after: 'safe-cursor' } }))
    const response = await run()
    expect(response.status).toBe(200)
    expect(INSPECT.fetch).toHaveBeenCalledTimes(4)
    expect(String(INSPECT.fetch.mock.calls[3][0])).toContain('/' + MEDIA + '/comments?')
    expect(new URL(INSPECT.fetch.mock.calls[3][0]).searchParams.get('after')).toBe('safe-cursor')
  })

  it('does not follow a provider-supplied url or expose provider auth errors', async () => {
    INSPECT.fetch.mockResolvedValueOnce(graph([{ id: ACCOUNT, username: 'theprompt.news' }]))
      .mockResolvedValueOnce(graph([{ id: MEDIA, comments_count: 1 }], { next: 'https://other.invalid/?access_token=secret' }))
      .mockResolvedValueOnce(Response.json({ error: { code: 190, message: 'secret' } }, { status: 400 }))
    const response = await run()
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('secret')
    expect(INSPECT.fetch).toHaveBeenCalledTimes(3)
    expect(INSPECT.upsert).not.toHaveBeenCalled()
  })
})
