import { it, expect, vi, afterEach } from 'vitest'
import { runNewsHunter } from '../media/news-hunter'
import { THE_PROMPT_IMAGE_PROJECT as project } from '../media/prompt-image-policy'
const client = vi.hoisted(() =>
  vi.fn(() => {
    throw Error('unexpected model call')
  }),
)
vi.mock('../media/text-client', () => ({ getMediaTextClient: client }))
vi.mock('../cost/governed-spend', () => ({ MEDIA_PIPELINE_PROJECT: 'fixture' }))
const url = 'https://deepmind.google/blog/controlled-trials/'
const item = (link: string) =>
  '<item><title>AI research benchmark findings</title><link>' +
  link +
  '</link><pubDate>' +
  new Date(Date.now() - 60000).toUTCString() +
  '</pubDate></item>'
const run = (result: unknown, id = project as string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string) =>
      u.includes('deepmind.google')
        ? new Response('<rss>' + item(url) + item(url) + item('https://example.org/news') + '</rss>')
        : new Response('', { status: 503 }),
    ),
  )
  const db = { from: () => ({ select: () => ({ eq: async () => result }) }) }
  return runNewsHunter({} as never, db as never, id, 5, [], 'mira-primary')
}
afterEach(() => {
  vi.unstubAllGlobals()
  expect(client).not.toHaveBeenCalled()
})
it('ranks only unique primary links without a model even when other feeds fail', async () => {
  expect((await run({ data: [] })).candidates.map((c) => c.story.url)).toEqual([url])
})
it('spreads discovery across publishers before repeating a feed', async () => {
  const aws = 'https://aws.amazon.com/blogs/machine-learning/model-evaluation/'
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (u: string) =>
        new Response(
          '<rss>' +
            (u.includes('deepmind.google')
              ? item(url) + item(url + 'more/')
              : u.includes('aws.amazon.com')
                ? item(aws)
                : '') +
            '</rss>',
        ),
    ),
  )
  const db = { from: () => ({ select: () => ({ eq: async () => ({ data: [] }) }) }) }
  const result = await runNewsHunter({} as never, db as never, project, 2, [], 'mira-primary')
  expect(new Set(result.candidates.map((c) => c.story.url))).toEqual(new Set([url, aws]))
})
it('skips previous items', async () => {
  expect((await run({ data: [{ url }] })).candidates).toEqual([])
})
it('stops on missing duplicate evidence', async () => {
  await expect(run({ error: {} })).rejects.toThrow('deduplication')
})
it('rejects a different project before fetch', async () => {
  await expect(run({}, 'other')).rejects.toThrow('Invalid Mira project')
  expect(fetch).not.toHaveBeenCalled()
})
it('shares one 8s budget across HN queries and preserves successful feeds', async () => {
  const timer = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce(() => timer.signal)
  try {
    const signals: (AbortSignal | null | undefined)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (u: string, init: RequestInit) => {
        if (u.includes('hn.algolia.com')) {
          signals.push(init.signal)
          if (signals.length === 1) return Response.json({ hits: [] })
          timer.abort()
          throw Error('timeout')
        }
        return u.includes('deepmind.google')
          ? new Response('<rss>' + item(url) + '</rss>')
          : new Response('', { status: 503 })
      }),
    )
    const db = { from: () => ({ select: () => ({ eq: async () => ({ data: [] }) }) }) }
    const result = await runNewsHunter({} as never, db as never, project, 5, [], 'mira-primary')
    expect(signals).toHaveLength(2)
    for (const signal of signals) expect(signal).toBe(timer.signal)
    expect(timeout.mock.calls[0]).toEqual([8000])
    expect(result.candidates.map((c) => c.story.url)).toEqual([url])
  } finally {
    timeout.mockRestore()
  }
})
