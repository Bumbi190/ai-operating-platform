import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import test from 'node:test'
import * as parse5 from 'parse5'
import ts from 'typescript'

const key = 'dummy-key-for-isolated-test'
const question = 'Vad är vädret i Malmö idag?'
const answer = 'I Malmö är det 9 grader enligt SMHI.'
const url = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/Example'
const suggestions =
  '<style>.chip { padding: 4px; }</style><div><svg><path d="M 0 0"></path></svg><a class="chip" href="' +
  url +
  '">Väder</a></div>'
const { outputText } = ts.transpileModule(
  readFileSync(new URL('./live-web-search.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
)
function fixture() {
  const candidate = {
    finishReason: 'STOP',
    content: { parts: [{ thought: true, text: 'hidden' }, { text: answer }] },
    groundingMetadata: {
      webSearchQueries: ['Väder Malmö'],
      groundingSupports: [{ groundingChunkIndices: [0] }],
      groundingChunks: [{ web: { uri: url, title: 'SMHI' } }],
      searchEntryPoint: { renderedContent: suggestions },
    },
  }
  const calls = []
  const state = { respond: () => Response.json({ candidates: [candidate] }) }
  const fakeFetch = async (...args) => {
    calls.push(args)
    return state.respond(...args)
  }
  const api = {}
  compileFunction(outputText, ['exports', 'require', 'fetch'])(
    api,
    (name) => {
      if (name === 'parse5') return parse5
      assert.equal(name, 'server-only')
      return {}
    },
    fakeFetch,
  )
  return {
    candidate,
    meta: candidate.groundingMetadata,
    calls,
    state,
    valid: api.isPublicQuery,
    search: (query = question, signal = new AbortController().signal) =>
      api.searchPublicWeb(key, query, signal),
  }
}

test('standalone Swedish questions, symbols and dates can be searched', () => {
  const { valid } = fixture()
  for (const query of [
    question,
    'VOLV-B.ST',
    'BRK.B',
    'NASDAQ: AAPL aktiekurs',
    'Hur står S&P 500 idag?',
    'Nyheter 2026-12-20',
    'Varför steg Tesla 3,5%?',
    'Volvo B aktiekurs i SEK',
  ])
    assert.equal(valid(query), true, query)
})

test('personal data, credentials, IDs and arbitrary origins never reach the network', async () => {
  const { search, calls } = fixture()
  for (const query of [
    '',
    null,
    false,
    '  ',
    {},
    'a'.repeat(181),
    'min kontaktperson',
    'BankID 45229',
    'personnummer 901124-1234',
    'DNI 12345678X',
    '070 123 45 67',
    'a@b.se',
    'jag snabel-a bolag punkt se',
    'gatan 1, kontaktuppgift',
    'https://google.com',
    'example.se',
    '127.0.0.1',
    'localhost:80',
    'öppna http://intranät',
    'ws://example',
    'data:text/html',
    'test\ntest',
    'osynlig\u200btext',
    'foo＠bar.se',
    'API key',
    'abc och lösenord',
    'sk-abcde',
    'Bearer 1234',
    'webb-ff123abc',
    '34324234-f20a-4da6-87da-dc354236d5aa',
    'a'.repeat(32),
    key,
  ]) {
    assert.equal(await search(query), null, String(query))
  }
  assert.equal(calls.length, 0)
})

test('only a fixed Gemini endpoint gets the header key and a single public prompt', async () => {
  const { search, calls } = fixture()
  const result = await search()
  assert.equal(calls.length, 1)
  const [[endpoint, opts]] = calls
  assert.equal(
    endpoint,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
  )
  assert.deepEqual(
    [opts.method, opts.credentials, opts.cache, opts.redirect],
    ['POST', 'omit', 'no-store', 'error'],
  )
  assert.equal(opts.headers['x-goog-api-key'], key)
  assert(!opts.body.includes(key))
  const body = JSON.parse(opts.body)
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: question }] }])
  assert.deepEqual(body.tools, [{ googleSearch: {} }])
  assert.equal(body.generationConfig.maxOutputTokens, 850)
  assert(Number.isFinite(Date.parse(result.asOf)))
  assert.deepEqual(result, { answer, suggestions, links: [{ title: 'SMHI', url }], asOf: result.asOf })
})

test('an aborted query, network error, oversized body, blocked and malformed results return nothing', async () => {
  const { search, calls, state } = fixture()
  assert.equal(await search(question, AbortSignal.abort()), null)
  assert.equal(calls.length, 0)
  for (const make of [
    () => {
      throw Error(key)
    },
    () => new Response(key, { status: 403 }),
    () => Response.json({ candidates: [] }),
    () => new Response('not json', { headers: { 'content-type': 'application/json' } }),
    () => Response.json('x'.repeat(135000)),
    () => Response.json({}, { headers: { 'content-length': '140000' } }),
  ]) {
    state.respond = make
    assert.equal(await search(), null)
  }
  const controller = new AbortController()
  state.respond = () => {
    controller.abort()
    return Response.json({})
  }
  assert.equal(await search(question, controller.signal), null)
})

test('missing evidence, thought-only responses, raw markup and leaked secrets fail closed', async () => {
  for (const change of [
    (f) => (f.candidate.finishReason = 'MAX_TOKENS'),
    (f) => f.candidate.content.parts.pop(),
    (f) => (f.candidate.content.parts[1].text = '<b>Aktuellt</b>'),
    (f) => (f.candidate.content.parts[1].text = key),
    (f) => (f.candidate.content.parts[1].text = 'OKÄNT'),
    (f) => (f.meta.webSearchQueries = []),
    (f) => (f.meta.searchEntryPoint = null),
    (f) => (f.meta.groundingChunks = []),
    (f) => (f.meta.groundingChunks[0].web.title = key),
    (f) => (f.meta.groundingSupports = [{ groundingChunkIndices: [2] }]),
    (f) => (f.meta.groundingSupports = []),
  ]) {
    const f = fixture()
    change(f)
    assert.equal(await f.search(), null)
  }
})

test('source links and Google search suggestions verify scheme, public host and passive markup', async () => {
  for (const href of [
    'javascript:evil()',
    'http://example.org',
    'https://localhost',
    'https://192.168.1.1',
    'https://[::1]/',
    'https://me:password@foo.com',
    'https://foo.local',
    'https://example.org:3000',
  ]) {
    const f = fixture()
    f.meta.groundingChunks[0].web.uri = href
    assert.equal(await f.search(), null)
  }
  for (const html of [
    '<script>x()</script>',
    '<img src=x onerror=alert(0)>',
    '<svg><animate /></svg>',
    '<a href="https://evil.com">X</a>',
    '<a href="javascript&#58;void(0)">X</a>',
    '<a href="' + url + '" target="_top">X</a>',
    '<a href="' + url + '" onclick="go()">X</a>',
    '<style>@import "x";</style>',
    key,
  ]) {
    const f = fixture()
    f.meta.searchEntryPoint.renderedContent += html
    assert.equal(await f.search(), null)
  }
})

test('equity quotes require a dated price in a named currency and venue', async () => {
  const f = fixture()
  const q = 'VOLV-B.ST aktiekurs'
  for (const text of [
    '293 SEK',
    'Nasdaq Stockholm 293 SEK',
    '2026-12-18 293 SEK',
    'Nasdaq Stockholm 2026-12-18 293',
  ]) {
    f.candidate.content.parts[1].text = text
    assert.equal(await f.search(q), null)
  }
  const text = 'Volvo B (VOLV B) stängde på Nasdaq Stockholm 2026-12-18 vid 293,20 SEK.'
  f.candidate.content.parts[1].text = text
  assert.equal((await f.search(q)).answer, text)
})
