import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn(), scoreScript: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: mocks.from }) }))
vi.mock('@/lib/media/quality', async () => ({
  ...await import('@/lib/media/quality-evaluation'),
  scoreScript: mocks.scoreScript,
}))

import { GET } from '@/app/api/media/cron/quality-recheck/route'

const id = 'a2000000-0000-4000-8000-000000000001'
const newsId = 'a2000000-0000-4000-8000-000000000002'
const projectId = 'a8a1b1f6-c222-4893-9399-b1fb3bc2fa52'
const accepted = { passed: true, verdict: 'Supported', overall: 9, hook_strength: 9, hallucination_risk: 9 }
const source = {
  title: 'A controlled synthetic study', url: 'https://example.test/article',
  summary: 'The study evaluated speech models on a fixed sample and reported both results and measured limitations.',
  key_insight: 'The sample size limits generalization.', raw_output: {},
}

function run() {
  return GET(new Request('https://example.test/api/media/cron/quality-recheck?scriptId=' + id, {
    headers: { authorization: 'Bearer fixture-only' },
  }))
}

function setup(opts: {
  script?: string; version?: number; article?: unknown; readError?: boolean; conflict?: boolean
} = {}) {
  const draft = {
    id, project_id: projectId, news_item_id: newsId, version: opts.version ?? 1, status: 'pending_review',
    hook: 'What did the study find?', script: opts.script ?? 'A short script.',
    quality_score: { passed: false, verdict: 'Quality check timed out' },
    generated_at: new Date(Date.now() - 15 * 60_000).toISOString(),
    published_at: null, voice_status: 'none', video_status: 'none', audio_url: null, video_url: null,
  }
  const reads = [
    { data: draft, error: null },
    { data: opts.article === undefined ? source : opts.article, error: opts.readError ? { message: 'failed' } : null },
    { data: opts.conflict ? null : { id }, error: null },
    { data: { id, status: 'approved', quality_score: accepted }, error: null },
  ]
  const queries = reads.map(result => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue(result),
  }))
  for (const q of queries) mocks.from.mockReturnValueOnce(q)
  return { queries, draft }
}

function expectNoClaim(queries: ReturnType<typeof setup>['queries']) {
  for (const q of queries) expect(q.update).not.toHaveBeenCalled()
  expect(mocks.scoreScript).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'fixture-only')
  mocks.from.mockReset()
  mocks.scoreScript.mockReset().mockResolvedValue(accepted)
})
afterEach(() => { vi.unstubAllEnvs() })

describe('Mira is isolated from legacy technical quality retries', () => {
  it.each([null, false, {}, { slot: '2026-12-28T17:00:00.000Z' }])(
    'holds a source-bound script before any update even with observation %#', async observation => {
      const { queries } = setup({ article: { ...source, raw_output: { mira_source_observation: observation } } })
      expect(await (await run()).json()).toMatchObject({ status: 'not_eligible', reason: 'mira_source_bound' })
      expect(mocks.from).toHaveBeenNthCalledWith(2, 'media_news_items')
      expect(queries[1].select).toHaveBeenCalledWith(expect.stringContaining('raw_output'))
      expect(queries[1].eq).toHaveBeenCalledWith('id', newsId)
      expect(queries[1].eq).toHaveBeenCalledWith('project_id', projectId)
      expectNoClaim(queries)
    },
  )

  it.each(['a'.repeat(352), 'a'.repeat(299) + String.fromCodePoint(0x1f600)])(
    'denies an overlong script before source lookup, claim or QA %#', async script => {
      const { queries } = setup({ script })
      expect(await (await run()).json()).toMatchObject({ status: 'not_eligible', reason: 'over_length' })
      expect(mocks.from).toHaveBeenCalledTimes(1)
      expectNoClaim(queries)
    },
  )

  it.each([
    { article: null, status: 422 }, { article: { ...source, summary: '' }, status: 422 },
    { readError: true, status: 503 },
  ])('does not consume the claim for an unavailable source %#', async opts => {
    const { queries } = setup(opts)
    expect((await run()).status).toBe(opts.status)
    expectNoClaim(queries)
  })

  it('does not pay on a lost claim', async () => {
    const { queries } = setup({ conflict: true })
    expect(await (await run()).json()).toMatchObject({ status: 'already_claimed' })
    expect(queries[2].eq).toHaveBeenCalledWith('news_item_id', newsId)
    expect(queries[3].update).not.toHaveBeenCalled()
    expect(mocks.scoreScript).not.toHaveBeenCalled()
  })

  it.each([1, 2])('keeps the original legacy claim and final save bound to version %i and the same story', async version => {
    const { queries, draft } = setup({ version, script: 'a'.repeat(300), article: { ...source, raw_output: null } })
    expect(await (await run()).json()).toMatchObject({ status: 'approved', approved: true })
    expect(mocks.from.mock.calls.map(args => args[0])).toEqual(['media_scripts', 'media_news_items', 'media_scripts', 'media_scripts'])
    for (const [offset, q] of queries.slice(2).entries()) {
      expect(q.eq).toHaveBeenCalledWith('news_item_id', newsId)
      expect(q.eq).toHaveBeenCalledWith('version', version + offset)
      expect(q.eq).toHaveBeenCalledWith('script', draft.script)
      expect(q.update).toHaveBeenCalledWith(expect.objectContaining({ version: version + offset + 1 }))
    }
    expect(mocks.scoreScript).toHaveBeenCalledOnce()
    expect(mocks.scoreScript).toHaveBeenCalledWith(
      expect.objectContaining({ context: 'AUTONOMOUS' }), draft.hook, draft.script,
      [source.title, source.summary, source.key_insight].join('\n'),
    )
    expect(queries[2].update.mock.invocationCallOrder[0]).toBeLessThan(mocks.scoreScript.mock.invocationCallOrder[0])
    expect(mocks.scoreScript.mock.invocationCallOrder[0]).toBeLessThan(queries[3].update.mock.invocationCallOrder[0])
  })
})
