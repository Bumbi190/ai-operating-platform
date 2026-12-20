import test from 'node:test'
import assert from 'node:assert/strict'
import { compileFunction } from 'node:vm'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const url = 'https://app.omniraos.se/api/atlas/gemini-owner/search'
const stub = 'synthetic-key-for-owner'
const query = 'Hur stängde OMXS30 senast?'
const source = readFileSync(
  new URL('../../../app/api/atlas/gemini-owner/search/route.ts', import.meta.url),
  'utf8',
)
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
function fixture({ disabled = false, owner = true, paused = false, noKey = false, late = false } = {}) {
  const calls = []
  const access = new AbortController()
  if (paused) access.abort()
  const base = '@/lib/atlas/voice-pilot/'
  let verified = 0
  const deps = {
    'owner-gemini-access': {
      resolveOwnerGeminiPreview: async (id) => id === 'me' && owner && (!late || ++verified < 3),
    },
    'owner-gemini-runtime-free.mjs': {
      runtimeAssistantConfig: () => (disabled ? null : { owner: 'me' }),
      getVerifiedFreeKey: async () => {
        calls.push('key')
        return noKey ? null : stub
      },
    },
    'owner-gemini-runtime-verification': { readAtlasRuntimeFreeSubject: async () => null },
    'stream-authority': {
      watchAtlasVoiceSession: () => ({
        ready: Promise.resolve(),
        signal: access.signal,
        dispose: () => calls.push('dispose'),
      }),
    },
    'live-web-search': {
      isPublicQuery: (q) => q === query,
      searchPublicWeb: async (k, q, signal) => {
        calls.push(['web', k === stub, q, !signal.aborted])
        return { answer: 'Answer with evidence', links: [], suggestions: 'Google', asOf: '2026-12-20' }
      },
    },
  }
  const api = {}
  compileFunction(outputText, ['exports', 'require'])(api, (k) => {
    assert(k.startsWith(base) && Object.hasOwn(deps, k.slice(base.length)))
    return deps[k.slice(base.length)]
  })
  const post = (body = { query }, origin = new URL(url).origin, path = '') =>
    api.POST(
      new Request(url + path, {
        method: 'POST',
        headers: { origin, 'Content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  return { post, calls, api }
}
test('search preview never calls a provider before origin, body, owner and stop checks', async () => {
  for (const entry of [{ owner: false }, { disabled: true }, { paused: true }, { noKey: true }]) {
    const { post, calls, api } = fixture(entry)
    assert.equal(api.GET, undefined)
    assert.equal((await post()).status, 404)
    assert.equal(calls.some(Array.isArray), false)
  }
  const { post, calls } = fixture()
  assert.equal((await post({ query }, 'https://cross.example')).status, 404)
  assert.equal((await post({ query }, undefined, '?question=a')).status, 404)
  for (const body of [
    { query: 'x'.repeat(2500) },
    { query: 'private' },
    { query, context: 'hidden' },
    null,
  ]) {
    assert.equal((await post(body)).status, 400)
  }
  assert.deepEqual(calls, [])
})
test('only the standalone question reaches search, no caching or late disclosure', async () => {
  const { post, calls } = fixture()
  const result = await post()
  assert.equal(result.status, 200)
  assert.match(result.headers.get('Cache-Control'), /no-store/)
  assert.doesNotMatch(await result.text(), /synthetic-key/)
  assert.equal((await post()).status, 429)
  assert.deepEqual(calls, ['key', ['web', true, query, true], 'dispose'])
  const late = fixture({ late: true })
  assert.equal((await late.post()).status, 404)
  assert.equal(late.calls.at(-1), 'dispose')
})
