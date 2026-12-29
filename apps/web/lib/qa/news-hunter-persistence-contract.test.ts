import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  currentDb: null as any,
  rewriterSignal: undefined as AbortSignal | undefined,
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
  getMediaTextClient: (ctx: { operation: string; signal?: AbortSignal }) => {
    if (ctx.operation === 'Rewrite Script') mocks.rewriterSignal = ctx.signal
    return { messages: {
      create: ctx.operation === 'Analyze News' ? vi.fn(async () => ({
        content: [{ type: 'text', text: JSON.stringify({
          title: 'Synthetic story', summary: 'Synthetic analyst summary', key_insight: 'Synthetic insight',
          virality_score: 82, content_angle: 'educational',
        }) }],
      })) : mocks.anthropicCreate,
    } }
  },
}))
vi.mock('@/lib/media/alert', () => ({ sendPipelineAlert: vi.fn(async () => undefined) }))
vi.mock('@/lib/media/quality', () => ({
  scoreScript: mocks.scoreScript,
  shouldRegenerate: mocks.shouldRegenerate,
  failedQualityScore: (verdict: string) => ({ overall: 0, passed: false, verdict, weak_spots: [] }),
}))

vi.mock('@/lib/cost/track', () => ({
  logLlmCost: vi.fn(),
}))

vi.mock('@/lib/atlas/content-tags', () => ({
  classifyTopic: () => 'ai-news',
}))

import { THE_PROMPT_IMAGE_PROJECT, THE_PROMPT_IMAGE_SLUG } from '@/lib/media/prompt-image-policy'
import { shouldRegenerate } from '@/lib/media/quality-evaluation'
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
    mocks.rewriterSignal = undefined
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
  describe('scheduled Mira narration', () => {
    const run = () => step1GET(cronRequest('/api/media/cron/step1'))
    const draftOfLength = (length: number) => ({ ...validDraft, script: 'x'.repeat(length) })
    const revised = { ...validDraft, hook: 'What did the researchers find at the workshop?',
      script: 'What did the researchers find at the workshop? Their test revealed a constraint. How would you check the result yourself?' }
    const feedCandidate = (slug: string) => {
      const row = makeCandidate('https://deepmind.google/blog/' + slug + '/')
      row.story.source = 'rss_deepmind'
      row.story.sourceLabel = 'DeepMind Blog'
      row.story.title = 'Laboratory measures task completion during a controlled trial'
      row.story.summary = 'A brief discovery notice.'
      row.story.publishedAt = new Date(Date.now() - 3_600_000)
      return row
    }
    const makePage = (stamp: string, word = 'evidence') => new Response(
      '<head><meta property="article:published_time" content="' + stamp + '"></head>' +
      '<main><h1>Laboratory measures task completion during a controlled trial</h1>' +
      '<p>' + (word + ' ').repeat(170) + '</p></main>',
      { headers: { 'content-type': 'text/html' } },
    )
    const useCandidates = (...slugs: string[]) => mocks.runNewsHunter.mockResolvedValue({
      ...makeHunterResult(), candidates: slugs.map(feedCandidate),
    })
    beforeEach(() => {
      vi.useFakeTimers()
      vi.stubEnv('H1_SPEND_GATE', '1')
      useCandidates('first-party')
      vi.stubGlobal('fetch', vi.fn(async () => makePage(new Date(Date.now() - 3_600_000).toISOString())))
      mocks.currentDb = makeDb({
        projectRows: [{ id: THE_PROMPT_IMAGE_PROJECT, slug: THE_PROMPT_IMAGE_SLUG }],
        mediaNewsInsertResults: [{ data: { id: 'mira-news' }, error: null }],
      })
      mocks.shouldRegenerate.mockImplementation(shouldRegenerate)
      mocks.scoreScript.mockResolvedValue({ overall: 9, hook_strength: 9, hallucination_risk: 9, passed: true })
    })
    afterEach(() => {
      vi.clearAllTimers()
      vi.useRealTimers()
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    })

    it('uses the exact primary page before Hermes when only 6.336 seconds remain', async () => {
      mocks.isHermesConfigured.mockReturnValue(true)
      mocks.runNewsHunter.mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + 21_664)
        return { ...makeHunterResult(), candidates: [feedCandidate('verified')] }
      })
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft))
      expect(await (await run()).json()).toMatchObject({ next: 'mira_private_review' })
      expect(fetch).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledWith(feedCandidate('verified').story.url, expect.objectContaining({ redirect: 'manual' }))
      expect(mocks.callHermesRead).not.toHaveBeenCalled()
      expect(mocks.anthropicCreate.mock.calls[0][0].messages[0].content).toContain('evidence evidence')
      expect(mocks.scoreScript.mock.calls[0][3]).toContain('evidence evidence')
    })

    it('skips the stale article even with a fresh feed date and saves only the next verified story', async () => {
      vi.setSystemTime(new Date('2026-12-23T16:20:00Z'))
      useCandidates('old', 'fresh')
      vi.mocked(fetch).mockResolvedValueOnce(makePage('2026-12-21T14:00:00Z', 'stale'))
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft))
      expect(await (await run()).json()).toMatchObject({ next: 'mira_private_review' })
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(mocks.currentDb.inserts.media_news_items).toEqual([
        expect.objectContaining({ url: feedCandidate('fresh').story.url,
          raw_output: expect.objectContaining({mira_source_observation:{
            canonical:feedCandidate('fresh').story.url, publishedAt:'2026-12-23T15:20:00.000Z',
            observedAt:'2026-12-23T16:20:00.000Z', slot:'2026-12-23T17:00:00.000Z',
            evidence:'article:published_time', bodySha256:expect.stringMatching(/^[a-f0-9]{64}$/),
            contextSha256:expect.stringMatching(/^[a-f0-9]{64}$/),
          }}),
        }),
      ])
      expect(mocks.anthropicCreate).toHaveBeenCalledOnce()
      expect(mocks.scoreScript.mock.calls[0][3]).not.toContain('stale stale')
    })

    it('rejects a story that will have expired by the summer morning slot', async () => {
      vi.setSystemTime(new Date('2026-07-06T05:20:00Z'))
      useCandidates('expires-before-slot')
      vi.mocked(fetch).mockResolvedValueOnce(makePage('2026-07-04T17:45:00Z'))
      expect(await (await run()).json()).toMatchObject({status:'insufficient_source_evidence'})
      expect(mocks.currentDb.inserts.media_news_items).toBeUndefined()
      expect(mocks.anthropicCreate).not.toHaveBeenCalled()
    })

    it('uses at most three probes, does not reread a URL and stops before persistence on failure', async () => {
      useCandidates('first', 'first', 'second', 'third', 'fourth')
      vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }))
      const response = await run()
      expect(response.status).toBe(422)
      expect(await response.json()).toMatchObject({ status: 'insufficient_source_evidence', checked: 3 })
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(mocks.currentDb.inserts.media_news_items).toBeUndefined()
      expect(mocks.anthropicCreate).not.toHaveBeenCalled()
      expect(mocks.scoreScript).not.toHaveBeenCalled()
    })

    it('charges the first timeout to the same budget as any second read', async () => {
      useCandidates('first', 'second')
      vi.mocked(fetch).mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + 4_501)
        return new Response(null, { status: 504 })
      })
      await run()
      expect(fetch).toHaveBeenCalledOnce()
      expect(mocks.anthropicCreate).not.toHaveBeenCalled()
      expect(mocks.currentDb.inserts.media_news_items).toBeUndefined()
    })

    it('ignores future-dated metadata and preserves the independent QA deadline', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(makePage(new Date(Date.now() + 60_000).toISOString()))
      await run()
      expect(mocks.anthropicCreate).not.toHaveBeenCalled()
      expect(mocks.currentDb.inserts.media_news_items).toBeUndefined()
    })

    it('keeps upstream custody holds ahead of article requests and model work', async () => {
      mocks.runNewsHunter.mockResolvedValue({ ...makeHunterResult(), miraHold: 'MIRA_SOURCE_CUSTODY_REQUIRED' })
      expect(await (await run()).json()).toEqual({ status: 'quality_hold', reason: 'MIRA_SOURCE_CUSTODY_REQUIRED' })
      expect(fetch).not.toHaveBeenCalled()
      expect(mocks.anthropicCreate).not.toHaveBeenCalled()
    })

    const opener = 'Could a more detailed plan make it easier for you to stick to a budget?'
    const closer = 'Which of these planning features would actually change how you shop?'
    const report = 'Example Labs says a planner can build a shopping list from a weekly menu and group the items by aisle. The example uses a three-day plan and does not establish that people spend less on groceries.'
    const oversized = {
      ...validDraft, hook: opener, cta: closer, script: [opener, report, closer].join(' '),
      captions: ['Can planning cut your bill?', 'What would you try first?'],
    }

    it.each(['writer', 'rewrite'])('fits only the questions on an overlong %s and reviews the exact result', async stage => {
      const expected = [oversized.captions[0], report, oversized.captions[1]].join(' ')
      expect(oversized.script.length).toBeGreaterThan(300)
      if (stage === 'rewrite') {
        mocks.anthropicCreate.mockResolvedValueOnce(done(draftOfLength(235)))
        mocks.scoreScript.mockResolvedValueOnce({ overall: 6.8, passed: false, verdict: 'needs example', weak_spots: [] })
      }
      mocks.anthropicCreate.mockResolvedValueOnce(done(oversized))
      expect(await (await run()).json()).toMatchObject({ next: 'mira_private_review' })
      const calls = stage === 'writer' ? 1 : 2
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(calls)
      expect(mocks.scoreScript).toHaveBeenCalledTimes(calls)
      const finalReview = mocks.scoreScript.mock.calls[calls - 1]
      expect(finalReview[1]).toBe(oversized.captions[0])
      expect(finalReview[2]).toBe(expected)
      expect(finalReview[3]).toContain('evidence evidence')
      expect(finalReview[3]).toBe(mocks.scoreScript.mock.calls[0][3])
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({
        status: 'approved', script: expected, hook: oversized.captions[0], cta: oversized.captions[1],
        raw_output: { script: expected, captions: oversized.captions },
      })
    })

    it('fits a single usable caption before paying for an overflow rewrite', async () => {
      const shortClose = 'Would you use that list?'
      const draft = { ...oversized, captions: ['A weekly menu', shortClose] }
      const expected = [opener, report, shortClose].join(' ')
      mocks.anthropicCreate.mockResolvedValueOnce(done(draft))
      await run()
      expect(mocks.anthropicCreate).toHaveBeenCalledOnce()
      expect(mocks.scoreScript).toHaveBeenCalledOnce()
      expect(mocks.scoreScript.mock.calls[0][2]).toBe(expected)
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({
        script: expected, hook: opener, cta: shortClose, status: 'approved',
      })
    })

    it('holds a locally fitted rejection without paying for a second repair', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(oversized))
      mocks.scoreScript.mockResolvedValueOnce({ overall: 6.8, passed: false, verdict: 'unsupported', weak_spots: [] })
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledOnce()
      expect(mocks.scoreScript).toHaveBeenCalledOnce()
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({
        script: mocks.scoreScript.mock.calls[0][2], status: 'pending_review', version: 1,
        quality_score: { passed: false, verdict: 'unsupported' },
      })
    })

    const narrowAngle = {
      passed: false, overall: 7.8, hook_strength: 9, visual_relevance: 7,
      shareability: 7, discussion_potential: 8, retention_score: 8, hallucination_risk: 10,
      verdict: 'Niche and hard to illustrate', weak_spots: ['Unclear visual sequence'],
    }

    it('targets the two weakest scores in one rewrite and independently reviews its exact script', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft)).mockResolvedValueOnce(done(revised))
      mocks.scoreScript.mockResolvedValueOnce(narrowAngle)
      await run()
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
      const message = mocks.anthropicCreate.mock.calls[1][0].messages[0].content
      expect(message).toContain('Show one object changing from input to visible result')
      expect(message).toContain('Replace jargon with a consequence a coworker can see')
      expect(mocks.scoreScript).toHaveBeenCalledTimes(2)
      expect(mocks.scoreScript.mock.calls[1][2]).toBe(revised.script)
      expect(mocks.scoreScript.mock.calls[1][3]).toBe(mocks.scoreScript.mock.calls[0][3])
    })

    it('prioritizes factual safety and never re-scores the same rejected narration', async () => {
      const copy = { ...validDraft, script: ' ' + validDraft.script.replace(/ /g, '  '), hook: 'New metadata?' }
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft)).mockResolvedValueOnce(done(copy))
      const rejection = { ...narrowAngle, hallucination_risk: 5 }
      mocks.scoreScript.mockResolvedValueOnce(rejection)
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
      expect(mocks.anthropicCreate.mock.calls[1][0].messages[0].content).toContain('Drop any unverified claim')
      expect(mocks.scoreScript).toHaveBeenCalledOnce()
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({
        script: validDraft.script, hook: validDraft.hook, quality_score: rejection, status: 'pending_review',
      })
    })

    it('grounds a rejected angle in the original article and isolates the rejected script as notes', async () => {
      const first = { ...validDraft, script: 'Why do people give up? Unsupported jump from search interest. What would help?' }
      mocks.anthropicCreate.mockResolvedValueOnce(done(first)).mockResolvedValueOnce(done(revised))
      mocks.scoreScript.mockResolvedValueOnce({ overall: 6, passed: false, verdict: 'Misleading', weak_spots: ['No example'] })
      await run()
      const rewrite = mocks.anthropicCreate.mock.calls[1][0]
      expect(rewrite.system).toContain('Search interest cannot establish behavior')
      expect(rewrite.system).toContain('input and result of that same example')
      const msg = rewrite.messages[0].content
      const notes = msg.split('\n').find((line: string) => line.startsWith('{"rejected"'))
      expect(JSON.parse(notes)).toEqual({ rejected: first.script, verdict: 'Misleading', weakSpots: ['No example'] })
      expect(msg.indexOf(notes)).toBeLessThan(msg.indexOf('BEGIN SOURCE EVIDENCE'))
      expect(msg).toContain('evidence evidence')
      const final = mocks.scoreScript.mock.calls[1]
      expect(final[2]).toBe(revised.script)
      expect(final[3]).toBe(mocks.scoreScript.mock.calls[0][3])
      expect(final[3]).not.toContain('Unsupported jump')
    })

    it('can reframe an attributed body without removing a limitation or overruling a factual veto', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(draftOfLength(235)))
        .mockResolvedValueOnce(done({ ...oversized, captions: ['Topic', 'Detail'] }))
      mocks.scoreScript.mockResolvedValueOnce({ overall: 6.8, passed: false, verdict: 'needs example', weak_spots: [] })
        .mockResolvedValueOnce({ overall: 8.6, hook_strength: 9, hallucination_risk: 5, passed: false, verdict: 'unsupported' })
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      const row = mocks.currentDb.inserts.media_scripts[0]
      expect(row.script.length).toBeLessThanOrEqual(300)
      expect(row.script).toBe([row.hook, report, row.cta].join(' '))
      expect(row.script).toBe(mocks.scoreScript.mock.calls[1][2])
      expect(row.quality_score.verdict).toBe('unsupported')
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
    })

    it('does not replace a scored rejection with an unreviewable longer rewrite', async () => {
      const original = draftOfLength(242)
      const rejection = { overall: 7.4, hook_strength: 6, passed: false, verdict: 'weak hook', weak_spots: [] }
      mocks.anthropicCreate.mockResolvedValueOnce(done(original)).mockResolvedValueOnce(done(draftOfLength(352)))
      mocks.scoreScript.mockResolvedValueOnce(rejection)
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.scoreScript).toHaveBeenCalledOnce()
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({ script: original.script, quality_score: rejection })
    })

    it.each(['unclear ending', 'unbounded body', 'misaligned hook'])('holds unsafe reframing for %s', async reason => {
      const draft = { ...oversized }
      if (reason === 'unclear ending') draft.script = draft.script.replace('groceries.', 'groceries...')
      if (reason === 'unbounded body') draft.script = draft.script.replace(report, report + ' ' + report)
      if (reason === 'misaligned hook') draft.hook = 'What does the supplier actually say?'
      mocks.anthropicCreate.mockResolvedValueOnce(done(draft)).mockResolvedValueOnce(done(draft))
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.scoreScript).not.toHaveBeenCalled()
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
    })

    it('sends one coherent brief and accepts exactly 300 characters only after QA', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(draftOfLength(300)))
      expect(await (await run()).json()).toMatchObject({ next: 'mira_private_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(1)
      const system = mocks.anthropicCreate.mock.calls[0][0].system
      expect(system).toContain('Hard maximum 300 characters')
      expect(system).toContain('FACTUAL SOURCE LOCK')
      expect(system).toContain('VISUAL TRUTH TEST')
      expect(system).toContain('ONE source-backed finding')
      expect(mocks.runNewsHunter.mock.calls[0][5]).toBe('mira-primary')
      expect(system).toContain('observable detail')
      expect(system).toContain('supported consequence before the closing question')
      expect(system).not.toMatch(/30-second AI news|55–70 words|3–4 rapid-fire|18–28 seconds|~22 seconds/)
      expect(mocks.scoreScript).toHaveBeenCalledTimes(1)
    })

    it.each([[33000,true,true],[41000,true,false],[33000,false,false]] as const)(
      'rechecks a 6.8 rejection at %i ms with spend gate %s only within budget',async (elapsed,gate,repair)=>{
        if (!gate) vi.stubEnv('H1_SPEND_GATE','0')
        mocks.anthropicCreate.mockImplementationOnce(async ()=>{
          vi.setSystemTime(Date.now()+elapsed)
          return done(draftOfLength(240))
        }).mockResolvedValueOnce(done(revised))
        mocks.scoreScript.mockResolvedValueOnce({overall:6.8,hook_strength:7,passed:false,
          verdict:'Missing a specific example',weak_spots:['No concrete detail']})
        const result=await (await run()).json()
        expect(result.editorialStatus).toBe(repair?'approved':'pending_review')
        expect(mocks.anthropicCreate).toHaveBeenCalledTimes(repair?2:1)
        expect(mocks.scoreScript).toHaveBeenCalledTimes(repair?2:1)
        if(repair) expect(mocks.scoreScript.mock.calls[1][2]).toBe(revised.script)
      })

    it.each([[301, 10_000], [379, 39_301], [425, 32_764]])(
      'shortens %i characters once with the original evidence at %i ms', async (length, elapsed) => {
        mocks.anthropicCreate.mockImplementationOnce(async () => {
          vi.setSystemTime(Date.now() + elapsed)
          return done(draftOfLength(length))
        }).mockResolvedValueOnce(done(revised))
        expect(await (await run()).json()).toMatchObject({ editorialStatus: 'approved', next: 'mira_private_review' })
        expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
        const [[first], [repair, format]] = mocks.anthropicCreate.mock.calls
        expect(format).toBe('prompt_script_v1')
        expect(repair.system).toBe(first.system)
        expect(repair.messages[0].content).toContain(length + ' characters')
        expect(first.messages[0].content).toContain('evidence evidence')
        expect(repair.messages[0].content).toContain('evidence evidence')
        expect(mocks.scoreScript).toHaveBeenCalledTimes(1)
        expect(mocks.scoreScript).toHaveBeenCalledWith(expect.anything(), revised.hook, revised.script,
          expect.stringContaining('evidence evidence'))
        expect(mocks.currentDb.inserts.media_scripts).toEqual([expect.objectContaining({
          news_item_id: 'mira-news', script: revised.script, hook: revised.hook, status: 'approved',
          voice_status: 'none', video_status: 'none',
        })])
      })

    it.each(['missing budget', 'too late', 'wrong slug'])('holds without dispatch for %s', async reason => {
      if (reason === 'missing budget') vi.stubEnv('H1_SPEND_GATE', '0')
      if (reason === 'wrong slug') mocks.currentDb = makeDb({
        projectRows: [{ id: THE_PROMPT_IMAGE_PROJECT, slug: 'unrelated' }], mediaNewsInsertResults: [],
      })
      mocks.anthropicCreate.mockImplementationOnce(async () => {
        if (reason === 'too late') vi.setSystemTime(Date.now() + 43_000)
        return done(draftOfLength(425))
      })
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(1)
      expect(mocks.scoreScript).not.toHaveBeenCalled()
    })

    it.each(['over limit', 'incomplete', '529', 'timeout'])('holds after one failed repair (%s)', async failure => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(draftOfLength(425))).mockImplementationOnce(async () => {
        if (failure === '529') throw new Error('529 overloaded')
        if (failure === 'timeout') return new Promise(() => {})
        if (failure === 'incomplete') return { ...done(revised), stop_reason: 'max_tokens' }
        return done(draftOfLength(301))
      })
      const pending = run()
      await vi.advanceTimersByTimeAsync(12_100)
      expect(await (await pending).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
      expect(mocks.scoreScript).not.toHaveBeenCalled()
      if (failure === 'timeout') expect(mocks.rewriterSignal?.aborted).toBe(true)
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({
        voice_status: 'none', video_status: 'none', quality_score: { passed: false },
      })
    })

    it('reserves the final seconds for storage when the independent review stalls', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(draftOfLength(425))).mockResolvedValueOnce(done(revised))
      mocks.scoreScript.mockImplementationOnce(() => new Promise(() => {}))
      const pending = run()
      await vi.advanceTimersByTimeAsync(8_001)
      expect(await (await pending).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
      expect(mocks.scoreScript).toHaveBeenCalledTimes(1)
      expect(mocks.currentDb.inserts.media_scripts[0]).toMatchObject({ script: revised.script, quality_score: { passed: false } })
    })

    it('does not turn a rejected shortened script into approval or a second rewrite', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(draftOfLength(425))).mockResolvedValueOnce(done(revised))
      mocks.scoreScript.mockResolvedValueOnce({ passed: false, overall: 7, hook_strength: 7, verdict: 'review' })
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(2)
      expect(mocks.scoreScript).toHaveBeenCalledTimes(1)
    })

    it('does not interpret missing QA as an overlength draft', async () => {
      mocks.anthropicCreate.mockResolvedValueOnce(done(validDraft))
      mocks.scoreScript.mockRejectedValueOnce(new Error('unavailable'))
      expect(await (await run()).json()).toMatchObject({ editorialStatus: 'pending_review' })
      expect(mocks.anthropicCreate).toHaveBeenCalledTimes(1)
    })
  })

  it('leaves other projects on the original format without the Mira ceiling', async () => {
    sourceReadyDb()
    mocks.anthropicCreate.mockResolvedValueOnce(done({ ...validDraft, script: 'x'.repeat(425) }))
    expect(await (await step1GET(cronRequest('/api/media/cron/step1'))).json()).toMatchObject({ editorialStatus: 'approved' })
    expect(mocks.anthropicCreate.mock.calls[0][0].system).toContain('~55–70 words')
    expect(mocks.scoreScript).toHaveBeenCalledTimes(1)
  })
})
