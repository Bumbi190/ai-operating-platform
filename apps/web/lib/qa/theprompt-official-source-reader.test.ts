import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))

import {
  readDirectOfficialArticle,
  extractOfficialArticleText,
  extractOfficialPublication,
  matchOfficialDeepMindIndexLink,
} from '@/lib/article/primary-source-reader'

const paragraph = [
  'The laboratory described a new research model at its official launch,',
  'explaining the precise test conditions and limitations of the system.',
  'The team also clarified that initial release eligibility differs from',
  'general availability, and that its performance claims use named benchmarks.',
].join(' ')
const article = '<main><article><h1>Introducing Gemini 4 Neon</h1>'
  + Array.from({length:7},(_,i) => '<p>Paragraph '+(i+1)+': '+paragraph+'</p>').join('')
  + '</article></main>'

describe('bounded primary-source HTML parser', () => {
  it('extracts source paragraphs under matching article title', () => {
    const text = extractOfficialArticleText(article, 'Introducing Gemini 4 Neon')
    expect(text).not.toBeNull()
    expect(text?.split(/\s+/).length).toBeGreaterThan(150)
    expect(text).toContain('limitations')
  })

  it('preserves benchmark headings, list qualifiers and paragraph boundaries', () => {
    const html = '<main><article><h1>Introducing Gemini 4 Neon</h1>'
      +'<h2>Results at xhigh thinking level</h2>'
      +'<ul><li>Cost per task is reported at xhigh on a named evaluation with a company baseline.</li></ul>'
      +Array.from({length:7},(_,i) => '<p>'+paragraph+' Context '+i+'.</p>').join('')
      +'</article></main>'
    const result = extractOfficialArticleText(html, 'Introducing Gemini 4 Neon')
    expect(result).not.toBeNull()
    expect(result).toContain('## Results at xhigh thinking level')
    expect(result).toContain('Cost per task is reported at xhigh')
    expect(result).toContain('\n\n')
  })

  it('rejects mismatched titles and navigation-only pages', () => {
    expect(extractOfficialArticleText(article, 'OpenAI Launches Another Model')).toBeNull()
    const nav = '<nav>'+paragraph.repeat(4)+'</nav><h1>Introducing Gemini 4 Neon</h1>'
    expect(extractOfficialArticleText(nav, 'Introducing Gemini 4 Neon')).toBeNull()
  })

  it('ignores script/navigation/footer text within the article', () => {
    const html = '<main><article><h1>Introducing Gemini 4 Neon</h1>'
      +'<nav>'+paragraph.repeat(3)+'</nav>'
      +'<script>'+paragraph.repeat(3)+'</script>'
      +'<footer>'+paragraph.repeat(3)+'</footer>'
      +'<p>'+paragraph+'</p></article></main>'
    expect(extractOfficialArticleText(html, 'Introducing Gemini 4 Neon')).toBeNull()
  })


  it('scoped Mira reader ignores related article cards before and inside the matching main', () => {
    const card = '<article><h2>Unrelated story</h2><p>'+paragraph+'</p></article>'
    const html = '<main>'+card+'<h1>Introducing Gemini 4 Neon</h1>'
      +Array.from({length:7},(_,i) => '<p>Paragraph '+(i+1)+': '+paragraph+'</p>').join('')
      +'<article><p>Unrelated card '+paragraph+'</p></article></main>'
    const result = extractOfficialArticleText(html, 'Introducing Gemini 4 Neon', true)
    expect(result).not.toBeNull()
    expect(result).toContain('Paragraph 1')
    expect(result).not.toContain('Unrelated card')
    expect(extractOfficialArticleText(html, 'Introducing Gemini 4 Neon')).toBeNull()
  })
  it('recognizes only title-correlated first-party Google index URLs', () => {
    const html = '<main><h3>Introducing Gemini 4 Neon</h3>'
      +'<p>Google DeepMind shares official research updates and links to its own published articles, including technical context, release details and primary sources.</p>'
      +'<a href="https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/?utm_source=deepmind.google">Learn more</a>'
      +'<a href="https://evil.google.evil.example/introducing-gemini-4-neon/">Evil mirror</a></main>'
    expect(matchOfficialDeepMindIndexLink(html, 'Introducing Gemini 4 Neon')).toBe(
      'https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/',
    )
    expect(matchOfficialDeepMindIndexLink(html, 'Completely Different Announcement')).toBeNull()
  })
})

describe('Mira bounded real reader transport (mock fetch only)',()=>{
 it('aborts the existing fetch at the caller budget, without retry',async()=>{
  vi.useFakeTimers()
  const read=vi.fn((_url:unknown,init:RequestInit)=>new Promise<Response>((_resolve,reject)=>{
    init.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  }))
  vi.stubGlobal('fetch',read)
  try {
   const pending=readDirectOfficialArticle('https://openai.com/index/test-source/','Official test article',1500)
   await vi.advanceTimersByTimeAsync(1499)
   expect(read).toHaveBeenCalledTimes(1)
   expect(read.mock.calls[0][1].signal?.aborted).toBe(false)
   await vi.advanceTimersByTimeAsync(1)
   expect(await pending).toBeNull()
   expect(read.mock.calls[0][1].signal?.aborted).toBe(true)
   expect(read).toHaveBeenCalledTimes(1)
  } finally {vi.unstubAllGlobals();vi.useRealTimers()}
 })
 it('rejects invalid time budget without any fetch',async()=>{
  const read=vi.fn()
  vi.stubGlobal('fetch',read)
  try {
   expect(await readDirectOfficialArticle('https://openai.com/index/test-source/','Official test article',0)).toBeNull()
   expect(read).not.toHaveBeenCalled()
  } finally {vi.unstubAllGlobals()}
 })
})
describe('scoped publisher acquisition metadata',()=>{
 it('distinguishes publication from modification and preserves timezone',()=>{
  const head='<head><meta property="article:published_time" content="2026-12-21T14:00:00+00:00"><meta property="article:modified_time" content="2026-12-22T14:02:46Z"></head>'
  expect(extractOfficialPublication(head+article,'https://deepmind.google/blog/story/')).toEqual({precision:'instant',value:'2026-12-21T14:00:00.000Z',evidence:'article:published_time'})
 })
 it('only uses a matching publisher timestamp for the Google AI feed',()=>{
  const url='https://blog.google/innovation-and-ai/story/'
  const head='<head><meta property="article:published_time" content="2026-12-21"><meta name="published_time" content="2026-12-21T16:00:00+00:00"></head>'
  expect(extractOfficialPublication(head+article,url)).toEqual({precision:'instant',value:'2026-12-21T16:00:00.000Z',evidence:'google:published_time'})
  expect(extractOfficialPublication(head.replace('21T','20T')+article,url)).toBeNull()
  expect(extractOfficialPublication(head+article,'https://deepmind.google/blog/story/')).toBeNull()
 })
 it('does not turn a date-only publisher display into a precise instant',()=>{
  const hero='<div data-article-hero-copy-region="meta"><p>December 22, 2026</p></div>'
  expect(extractOfficialPublication(hero+article,'https://openai.com/index/story/')).toEqual({precision:'day',value:'2026-12-22',evidence:'openai-article-hero'})
 })
 it('rejects missing, contradictory and impossible publication timestamps',()=>{
  const meta=(v:string)=>'<meta property="article:published_time" content="'+v+'">'
  expect(extractOfficialPublication('<head>'+meta('2026-02-30T12:00:00Z')+'</head>'+article,'https://deepmind.google/blog/story/')).toBeNull()
  expect(extractOfficialPublication('<head>'+meta('2026-12-21T14:00:00Z')+meta('2026-12-22T14:00:00Z')+'</head>'+article,'https://deepmind.google/blog/story/')).toBeNull()
  expect(extractOfficialPublication('<head><meta property="article:modified_time" content="2026-12-22T14:00:00Z"></head>'+article,'https://deepmind.google/blog/story/')).toBeNull()
 })
})
