import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

const require = createRequire(import.meta.url)
const ts = process.env.PROMPT_TEST_DEPS
  ? require(resolve(process.env.PROMPT_TEST_DEPS, 'typescript')) : require('typescript')
function fixture(path, modules = {}, env = {}) {
  const output = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  runInNewContext(output, {
    exports, URL, URLSearchParams, AbortSignal, Buffer, setTimeout, clearTimeout, process: { env },
    console: { log() {}, warn() {}, error() {} },
    fetch: () => { throw Error('Network disabled for retirement checks') },
    require(name) {
      if (!(name in modules)) throw Error('Unmocked import ' + name)
      return modules[name]
    },
  })
  return exports
}

const policy = fixture('./prompt-image-policy.ts')
const project = policy.THE_PROMPT_IMAGE_PROJECT
const family = '77cda551-57c9-4dc0-b019-1bb6438777f7'
const context = projectId => ({ context: 'AUTONOMOUS', scope: { kind: 'PROJECT', project: { projectId } } })
const sharedPayer = { projectSlug: 'ai-media-automation' }
const policyModules = { '@/lib/media/prompt-image-policy': policy }
const reason = { code: policy.PROMPT_IDEOGRAM_DISABLED }
const normalized = data => JSON.parse(JSON.stringify(data))

test('retirement is limited to The Prompt execution project, not the shared billing account', () => {
  assert.equal(policy.isIdeogramBlockedForScope(context(project).scope), true)
  assert.equal(policy.isIdeogramBlockedForScope({ kind: 'PROJECT', project: sharedPayer }), true)
  assert.equal(policy.isIdeogramBlockedForScope(context(family).scope), false)
  assert.equal(policy.isIdeogramBlockedForScope({ kind: 'GLOBAL_ONLY' }), false)
})

test('both Ideogram clients refuse The Prompt before credential lookup or budget', async () => {
  let lookups = 0
  const client = fixture('./image-client.ts', {
    ...policyModules, 'server-only': {}, '@/lib/cost/track': {}, '@/lib/cost/budget-gate': {},
    '@/lib/cost/rates': {}, '@/lib/cost/current-image-rates': {}, '@/lib/cost/spend-gate-flag': {},
    '@/lib/cost/governed-spend': {}, '@/lib/supabase/admin': {},
    '@/lib/governance/execution-signal': {}, '@/lib/media/job/dispatch': {},
  }, new Proxy({}, { get: () => { lookups++; return undefined } }))
  for (const generate of [client.generateIdeogramV3, client.generateIdeogramLegacy]) {
    await assert.rejects(generate({ project: { projectId: family }, execution: context(project) }, {}), reason)
  }
  assert.equal(lookups, 0)
  await assert.rejects(client.generateIdeogramV3({ project: sharedPayer, execution: context(family) }, {}), /IDEOGRAM_API_KEY not set/)
  assert.equal(lookups, 1)
})

test('scene preparation is refused before a text-planning or image request only for The Prompt', async () => {
  const calls = []
  const stop = new Error('test harness stops at the paid planner boundary')
  const planner = fixture('./ideogram.ts', {
    ...policyModules,
    '@/lib/media/text-client': { getMediaTextClient: ctx => ({
      messages: { create: () => { calls.push(ctx); throw stop } },
    }) },
    '@/lib/media/image-client': {},
    '@/lib/cost/governed-spend': { MEDIA_PIPELINE_PROJECT: sharedPayer },
    '@/lib/cost/spend-identity': {},
    '@/lib/article/photo-editor': { ANTI_STOCK_BANLIST: [] },
  })
  await assert.rejects(planner.generateNewsImages('headline', 'script', 3, context(project), sharedPayer), reason)
  await assert.rejects(planner.generateNewsImage('headline', 'script', context(project), sharedPayer), reason)
  await assert.rejects(planner.generateSceneImages('script', 'hook', context(project), sharedPayer), reason)
  assert.equal(calls.length, 0)
  await assert.rejects(planner.generateNewsImages('headline', 'script', 3, context(family), sharedPayer), stop)
  assert.equal(calls.length, 1)
})

test('the retirement refusal is not automatically retried, even with custom retry rules', async () => {
  const retry = fixture('./retry.ts', {
    './meta-errors': { redactSecrets: value => value }, './prompt-image-policy': policy,
  })
  let attempts = 0
  await assert.rejects(retry.withRetry(async () => {
    attempts++
    throw new policy.PromptIdeogramDisabledError()
  }, { attempts: 3, isPermanent: () => false }), reason)
  assert.equal(attempts, 1)
})

const baseScript = {
  id: '44aabeed-9e90-42c0-9131-d77f15654597', project_id: project, images: [], script: 'A new rendering workflow',
  hook: 'A workflow', duration_ms: 10000, audio_url: 'fixture://audio',
}

function cronFixture(step, script) {
  const writes = [], images = [], renders = [], clauses = []
  const query = {
    select() { return this }, eq() { return this }, order() { return this },
    limit() { return this }, gte() { return this },
    neq(...args) { clauses.push(['neq', ...args]); return this },
    or(...args) { clauses.push(['or', ...args]); return this },
    single: async () => ({ data: script }),
    update(change) { writes.push(change); return this },
  }
  const modules = {
    ...policyModules,
    '@/lib/media/orchestrator/retry-authority': { dispatchedGenerationIsNotRetryable: () => () => false },
    'next/server': { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    '@/lib/supabase/admin': { createAdminClient: () => ({ from: () => query }) },
    '@/lib/media/elevenlabs': { generateVoiceover() { throw Error('voice should be held') } },
    '@/lib/media/ideogram': { generateNewsImages() { images.push('ideogram'); throw Error('image should be held') } },
    '@/lib/media/storage': {},
    '@/lib/media/video-props': { buildVideoInputProps: async props => props },
    '@/lib/media/lambda-render': { startLambdaRender: async (...args) => { renders.push(args); return { renderId: 'fixture-render', bucketName: 'fixture-bucket' } } },
    '@/lib/media/run-log': { logRun: async () => null },
    '@/lib/media/retry': { withRetry: fn => fn() },
    '@/lib/media/alert': {},
    '@/lib/cost/governed-spend': { MEDIA_PIPELINE_PROJECT: sharedPayer },
    '@/lib/governance/execution-stop': { GLOBAL_ONLY: { kind: 'GLOBAL_ONLY' }, projectScope: project => ({ kind: 'PROJECT', project }) },
    '@/lib/governance/execution-dispatch': { assertExecutionDispatchAllowed: async () => {}, stopIsNotRetryable: () => () => false },
  }
  const route = fixture('../../app/api/media/cron/' + step + '/route.ts', modules, { CRON_SECRET: 'mock-cron' })
  const run = (manual = true) => route.GET({
    headers: new Map([['authorization', 'Bearer mock-cron']]),
    url: 'http://fixture.invalid/' + (manual ? '?scriptId=' + script.id : ''),
  })
  return { run, writes, images, renders, clauses }
}

test('direct Step 2 exits before script claim or paid voice while no image provider is live', async () => {
  const f = cronFixture('step2', baseScript)
  const r = await f.run()
  assert.equal(r.body.status, 'blocked')
  assert.equal(r.body.reason, policy.PROMPT_IDEOGRAM_DISABLED)
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.images, [])
})

test('scheduled Step 2 excludes The Prompt instead of displacing other eligible jobs', async () => {
  const f = cronFixture('step2', null)
  assert.equal((await f.run(false)).body.status, 'nothing_to_do')
  assert.deepEqual(f.clauses[0], ['neq', 'project_id', project])
})

test('direct Step 3 does not claim or fall back to Ideogram for The Prompt with missing images', async () => {
  const f = cronFixture('step3', baseScript)
  const r = await f.run()
  assert.equal(r.body.status, 'blocked')
  assert.equal(r.body.reason, policy.PROMPT_IDEOGRAM_DISABLED)
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.images, [])
  assert.deepEqual(f.renders, [])
})

test('scheduled Step 3 uses the retirement filter and still renders prepared scenes', async () => {
  const f = cronFixture('step3', { ...baseScript, images: ['fixture://prepared-image'] })
  const r = await f.run(false)
  assert.deepEqual(f.clauses[0], ['or', policy.IDEOGRAM_RETIREMENT_RENDER_FILTER])
  assert.equal(r.status, 200)
  assert.equal(r.body.renderId, 'fixture-render')
  assert.deepEqual(normalized(f.renders[0][1].images), ['fixture://prepared-image'])
  assert.deepEqual(f.images, [])
})

test('retry selection filters out held rows before limited selections and preserves QA transitions', () => {
  const src = readFileSync(new URL('../../app/api/media/cron/pipeline-retry/route.ts', import.meta.url), 'utf8')
  const selection = name => src.slice(src.indexOf('data: ' + name), src.indexOf('.limit(PER_TICK)', src.indexOf('data: ' + name)))
  assert.match(selection('voiceDue'), /\.neq\('project_id', THE_PROMPT_IMAGE_PROJECT\)/)
  assert.match(selection('renderDue'), /\.or\(IDEOGRAM_RETIREMENT_RENDER_FILTER\)/)
  assert.match(selection('orphanDue'), /\.or\(IDEOGRAM_RETIREMENT_RENDER_FILTER\)/)
  assert.match(src, /rechecked\?\.status === 'approved' && !isThePromptImageProject\(voiceProject.id\)/)
  assert.match(src, /voiceRescueMayDispatch && !isThePromptImageProject\(voiceProject.id\)/)
})
