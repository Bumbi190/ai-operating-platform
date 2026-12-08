import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  currentDb: null as any,
  runNewsHunter: vi.fn(),
  logRun: vi.fn(),
  anthropicCreate: vi.fn(),
  scoreScript: vi.fn(),
  shouldRegenerate: vi.fn(),
  callHermesTrends: vi.fn(),
  callHermesScrape: vi.fn(),
  callHermesRead: vi.fn(),
  isHermesConfigured: vi.fn(),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => mocks.currentDb,
}))

vi.mock('@/lib/media/news-hunter', () => ({
  runNewsHunter: mocks.runNewsHunter,
}))

vi.mock('@/lib/media/run-log', () => ({
  logRun: mocks.logRun,
}))

vi.mock('@anthropic-ai/sdk', () => ({
  Anthropic: vi.fn(() => ({
    messages: { create: mocks.anthropicCreate },
  })),
}))

vi.mock('@/lib/media/hermes', () => ({
  callHermesScrape: mocks.callHermesScrape,
  callHermesRead: mocks.callHermesRead,
  callHermesTrends: mocks.callHermesTrends,
  callHermesCompetitors: vi.fn(),
  isHermesConfigured: mocks.isHermesConfigured,
}))

vi.mock('@/lib/media/text-client', () => ({
  getMediaTextClient: (ctx: { operation: string }) => ({ messages: {
    create: ctx.operation === 'Analyze News' ? vi.fn(async () => ({
      content: [{ type: 'text', text: JSON.stringify({
        title: 'Synthetic story', summary: 'Synthetic analyst summary', key_insight: 'Synthetic insight',
        virality_score: 82, content_angle: 'educational',
      }) }],
    })) : mocks.anthropicCreate,
  } }),
}))
vi.mock('@/lib/media/alert', () => ({ sendPipelineAlert: vi.fn(async () => undefined) }))
vi.mock('@/lib/media/quality', () => ({
  scoreScript: mocks.scoreScript,
  shouldRegenerate: mocks.shouldRegenerate,
  failedQualityScore: (verdict: string) => ({ overall: 0, passed: false, verdict, weak_spots: [] }),
}))

vi.mock('@/lib/media/script-prompt', () => ({
  NEWS_SYSTEM: 'news-system',
  buildScriptSystem: () => 'script-system',
}))

vi.mock('@/lib/cost/track', () => ({
  logLlmCost: vi.fn(),
}))

vi.mock('@/lib/atlas/content-tags', () => ({
  classifyTopic: () => 'ai-news',
}))

import { GET as newsCronGET } from '@/app/api/media/news/cron/route'
import { GET as step1GET } from '@/app/api/media/cron/step1/route'

type DbResult = { data: any; error: any }

function duplicateUrlError() {
  return {
    code: '23505',
    message: 'duplicate key value violates unique constraint "unique_project_news_url"',
    details: 'Key (project_id, url) already exists.',
  }
}

function makeCandidate(url = 'https://techcrunch.com/old-story') {
  return {
    rank: 1,
    story: {
      title: 'Old story resurfaced',
      url,
      summary: 'A previously covered story is trending again after researchers described a new constraint and a test at a regional workshop.',
      source: 'rss_techcrunch',
      sourceLabel: 'TechCrunch AI',
      publishedAt: new Date('2026-07-06T06:00:00Z'),
      engagementScore: 0,
      authorityWeight: 0.8,
      viralityScore: 82,
    },
    editorialNote: 'Good but already persisted.',
    suggestedAngle: 'educational',
    estimatedViralityScore: 82,
  }
}

function makeHunterResult() {
  return {
    fetchedAt: '2026-07-06T06:30:00Z',
    totalFetched: 1,
    afterDedup: 1,
    candidates: [makeCandidate()],
    claudeSummary: 'One duplicate candidate.',
  }
}

function makeDb(opts: {
  mediaNewsInsertResults: DbResult[]
  projectRows?: Array<Record<string, unknown>>
}) {
  const inserts: Record<string, unknown[]> = {}
  const projectRows = opts.projectRows ?? [{ id: 'project-1', name: 'The Prompt', slug: 'ai-media-automation' }]

  function selectBuilder(table: string) {
    const chain: any = {
      eq: () => chain,
      not: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: table === 'projects' ? projectRows[0] : null, error: null }),
      then: (resolve: (value: DbResult) => void) => {
        if (table === 'projects') return Promise.resolve({ data: projectRows, error: null }).then(resolve)
        return Promise.resolve({ data: [], error: null }).then(resolve)
      },
    }
    return chain
  }

  function insertBuilder(table: string, payload: unknown) {
    ;(inserts[table] ??= []).push(payload)
    const chain: any = {
      select: () => chain,
      single: async () => {
        if (table === 'media_news_items') {
          return opts.mediaNewsInsertResults.shift() ?? { data: { id: 'news-1' }, error: null }
        }
        if (table === 'media_scripts') return { data: { id: 'script-1' }, error: null }
        return { data: { id: `${table}-1` }, error: null }
      },
    }
    return chain
  }

  return {
    from: (table: string) => ({
      select: () => selectBuilder(table),
      insert: (payload: unknown) => insertBuilder(table, payload),
      update: (payload: unknown) => ({
        eq: async () => {
          ;(inserts[`${table}:updates`] ??= []).push(payload)
          return { data: null, error: null }
        },
      }),
    }),
    inserts,
  }
}

function cronRequest(path: string) {
  return new Request(`http://localhost${path}`, {
    headers: { authorization: 'Bearer test-secret' },
  })
}

describe('News Hunter persistence contract', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'test-secret'
    mocks.runNewsHunter.mockReset()
    mocks.logRun.mockReset()
    mocks.anthropicCreate.mockReset()
    mocks.scoreScript.mockReset().mockResolvedValue({ overall: 9, hook_strength: 9, passed: true, verdict: 'pass', weak_spots: [] })
    mocks.shouldRegenerate.mockReset().mockReturnValue(false)
    mocks.callHermesTrends.mockReset()
    mocks.callHermesScrape.mockReset()
    mocks.callHermesRead.mockReset()
    mocks.isHermesConfigured.mockReset().mockReturnValue(false)
    mocks.logRun.mockResolvedValue('run-1')
    mocks.callHermesTrends.mockResolvedValue(null)
    mocks.runNewsHunter.mockResolvedValue(makeHunterResult())
  })

  it('news cron reports duplicate/no-work instead of saved when media_news_items insert hits the URL constraint', async () => {
    const db = makeDb({ mediaNewsInsertResults: [{ data: null, error: duplicateUrlError() }] })
    mocks.currentDb = db

    const res = await newsCronGET(cronRequest('/api/media/news/cron'))
    expect(res.status).toBe(200)
    const json = await res.json()

    expect(json.projects).toHaveLength(1)
    expect(json.projects[0]).toMatchObject({
      status: 'duplicate_existing_story',
      reason: 'duplicate_url',
    })
    expect(json.projects[0].newsItemId).toBeUndefined()
    expect(mocks.logRun).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'Fetch AI News',
      status: 'done',
      context: { storiesSaved: 0 },
    }))
  })

  it('news cron exposes non-duplicate persistence failures as endpoint failures', async () => {
    const db = makeDb({
      mediaNewsInsertResults: [{ data: null, error: { code: 'XX000', message: 'database write failed' } }],
    })
    mocks.currentDb = db

    const res = await newsCronGET(cronRequest('/api/media/news/cron'))
    expect(res.status).toBe(500)
    const json = await res.json()

    expect(json.projects[0]).toMatchObject({
      status: 'error',
      error: 'database write failed',
    })
    expect(mocks.logRun).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'Fetch AI News',
      status: 'failed',
      context: { storiesSaved: 0 },
    }))
  })

  it('step1 passes its six-second third-party article budget to the HTTP client before any script spend', async () => {
    vi.useFakeTimers()
    const stop = new Error('synthetic stop before paid script generation')
    const db = makeDb({ mediaNewsInsertResults: [{ data: { id: 'news-new' }, error: null }] })
    mocks.currentDb = db
    mocks.isHermesConfigured.mockReturnValue(true)
    mocks.runNewsHunter.mockResolvedValue({ ...makeHunterResult(), candidates: [], afterDedup: 0 })
    // Exercise the existing structured Hermes fallback without paid analysis.
    mocks.callHermesScrape.mockResolvedValue({
      title: 'Synthetic story', url: 'https://techcrunch.com/old-story', source_name: 'Synthetic',
      summary: 'Synthetic summary', key_insight: 'Synthetic insight', virality_score: 82, content_angle: 'educational',
    })
    mocks.callHermesRead.mockRejectedValue(stop)
    try {
      await expect(step1GET(cronRequest('/api/media/cron/step1'))).rejects.toThrow(stop)
      expect(mocks.callHermesRead).toHaveBeenCalledWith('https://techcrunch.com/old-story', 6_000)
      expect(mocks.runNewsHunter).toHaveBeenCalledTimes(1)
      expect(mocks.anthropicCreate).not.toHaveBeenCalled()
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })

  it('step1 treats duplicate-only candidates as no-work and does not create a script with news_item_id null', async () => {
    const db = makeDb({ mediaNewsInsertResults: [{ data: null, error: duplicateUrlError() }] })
    mocks.currentDb = db

    const res = await step1GET(cronRequest('/api/media/cron/step1'))
    expect(res.status).toBe(200)
    const json = await res.json()

    expect(json).toMatchObject({
      status: 'duplicate_existing_story',
      duplicateCount: 1,
    })
    expect(db.inserts.media_scripts ?? []).toHaveLength(0)
    expect(mocks.runNewsHunter).toHaveBeenCalledTimes(1)
    // Trends previously ran in parallel but were never passed to News Hunter.
    // Avoid optional 7-second Hermes work which cannot affect the selection.
    expect(mocks.callHermesTrends).not.toHaveBeenCalled()
    expect(mocks.anthropicCreate).not.toHaveBeenCalled()
  })

  function sourceReadyDb() {
    const db = makeDb({ mediaNewsInsertResults: [{ data: { id: 'news-new' }, error: null }] })
    mocks.currentDb = db
    return db
  }

  const validDraft = {
    hook: 'A source-grounded synthetic news hook',
    script: 'A synthetic narration grounded in the test source.',
    captions: ['First caption', 'Second caption'],
    hashtags: ['#AI', '#Tech'],
    cta: 'What do you think?',
    tone: 'insider',
    estimated_duration: '~22 seconds',
    difficulty: 'intermediate',
  }
  const done = (draft: unknown) => ({
    stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(draft) }],
  })

  it('only a valid structured writer reply proceeds to editorial QA and persistence', async () => {
    vi.useFakeTimers()
    try {
      const db = sourceReadyDb()
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft))
      const res = await step1GET(cronRequest('/api/media/cron/step1'))
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ status: 'step1_done', editorialStatus: 'approved' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(1)
      expect(mocks.anthropicCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-sonnet-4-6', max_tokens: 2000 }), 'prompt_script_v1',
      )
      expect(mocks.scoreScript).toHaveBeenCalledWith(expect.anything(), validDraft.hook, validDraft.script,
        expect.stringContaining('previously covered story'))
      expect(db.inserts.media_scripts).toEqual([expect.objectContaining({ hook: validDraft.hook, status: 'approved' })])
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })

  it.each([
    { envelope: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Not JSON' }] }, reason: 'invalid_json' },
    { envelope: done({ hook: validDraft.hook }), reason: 'invalid_shape' },
    { envelope: { ...done(validDraft), stop_reason: 'max_tokens' }, reason: 'truncated' },
    { envelope: { ...done(validDraft), stop_reason: 'refusal' }, reason: 'refused' },
  ])('does not re-run the writer, score or save an invalid writer reply ($reason)', async ({ envelope, reason }) => {
    vi.useFakeTimers()
    try {
      const db = sourceReadyDb()
      mocks.anthropicCreate.mockResolvedValueOnce(envelope)
      const res = await step1GET(cronRequest('/api/media/cron/step1'))
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({ status: 'script_invalid_format', reason })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(1)
      expect(mocks.scoreScript).not.toHaveBeenCalled()
      expect(db.inserts.media_scripts).toBeUndefined()
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })

  it('keeps the original in manual review when rewrite is incomplete', async () => {
    vi.useFakeTimers()
    try {
      const db = sourceReadyDb()
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft)).mockResolvedValueOnce({
        ...done({ ...validDraft, hook: 'Must not be used' }), stop_reason: 'max_tokens',
      })
      mocks.shouldRegenerate.mockReturnValue(true)
      mocks.scoreScript.mockResolvedValueOnce({ overall: 5, hook_strength: 5, passed: false, verdict: 'retry', weak_spots: [] })
      const res = await step1GET(cronRequest('/api/media/cron/step1'))
      expect(await res.json()).toMatchObject({ status: 'step1_review_required' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
      expect(mocks.anthropicCreate.mock.calls.every((a: any[]) => a[1] === 'prompt_script_v1')).toBe(true)
      expect(mocks.scoreScript).toHaveBeenCalledTimes(1)
      expect(db.inserts.media_scripts).toEqual([expect.objectContaining({
        hook: validDraft.hook, status: 'pending_review', voice_status: 'none',
      })])
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })

  it('submits a valid rewrite to a fresh independent QA pass before saving it', async () => {
    vi.useFakeTimers()
    try {
      const db = sourceReadyDb()
      const revise = { ...validDraft, hook: 'A rewritten source-grounded synthetic news hook' }
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft)).mockResolvedValueOnce(done(revise))
      mocks.shouldRegenerate.mockReturnValueOnce(true).mockReturnValueOnce(false)
      mocks.scoreScript.mockResolvedValueOnce({ overall: 5, hook_strength: 5, passed: false, verdict: 'retry', weak_spots: [] })
      const res = await step1GET(cronRequest('/api/media/cron/step1'))
      expect(await res.json()).toMatchObject({ status: 'step1_done', editorialStatus: 'approved', hook: revise.hook })
      expect(mocks.scoreScript).toHaveBeenCalledTimes(2)
      expect(mocks.scoreScript.mock.calls.map(args => args[1])).toEqual([validDraft.hook, revise.hook])
      expect(db.inserts.media_scripts).toEqual([expect.objectContaining({ hook: revise.hook, status: 'approved' })])
    } finally {
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })
})
