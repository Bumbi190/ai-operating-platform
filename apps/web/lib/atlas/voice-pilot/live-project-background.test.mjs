import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const { outputText } = ts.transpileModule(
  readFileSync(new URL('./live-project-background.ts', import.meta.url), 'utf8'),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
)
const owner = '01111111-1111-4111-8111-111111111111'
const project = { id: '02222222-2222-4222-8222-222222222222', slug: 'test' }
const time = '2026-12-03T11:00:00.123456+00:00'
const asOf = '2026-12-03'
const clean = (text, max) =>
  typeof text === 'string' && !/@|https:|hemlig/.test(text) ? text.trim().slice(0, max) || null : null

function example() {
  const db = {}
  const controller = new AbortController()
  const calls = []
  const view = {
    project: { ...project },
    revision: {
      createdAt: time,
      profile: {
        description: 'Verkstad',
        audience: 'Barn',
        tone: 'private',
        websiteUrl: 'https://unused.test',
      },
    },
    assets: ['private'],
  }
  const brief = {
    kind: 'executive_brief',
    projectId: project.id,
    subject: { kind: 'project', id: project.id },
    supersededBy: null,
    producedAt: time,
    body: {
      scope: 'project',
      projectId: project.id,
      situation: 'Växande',
      whatChanged: [{ detail: 'Högre aktivitet', evidence: ['private'] }],
      recommendations: [{ summary: 'Testa mer', counterfactual: 'private' }],
      whatNeedsYou: [{ detail: 'Testa mer' }, { detail: 'Välj nivå' }],
      sourcedFrom: ['private'],
      noMaterialChange: false,
    },
  }
  const result = { status: 'ok', brief }
  const sources = { profile: () => view, brief: () => result }
  const imports = {
    'server-only': {},
    '@/lib/social-launch/profile/store': {
      readSocialProfile: (...args) => {
        calls.push(['profile', ...args])
        return sources.profile()
      },
    },
    '../intelligence/principal-read': {
      readExecutiveBriefForPrincipal: (args) => {
        calls.push(['brief', args])
        return sources.brief()
      },
    },
  }
  const api = {}
  compileFunction(outputText, ['exports', 'require'])(api, (key) => imports[key])
  const read = (p = project, user = owner) => api.projectBackground(db, user, p, controller.signal, clean)
  return { db, calls, view, brief, result, sources, controller, read }
}

test('reads just one named project and returns only dated, selected fields', async () => {
  const { db, calls, read } = example()
  assert.deepEqual(await read(), {
    profile: { asOf, description: 'Verkstad', audience: 'Barn' },
    brief: {
      asOf,
      situation: 'Växande',
      whatChanged: ['Högre aktivitet'],
      recommendations: ['Testa mer'],
      whatNeedsYou: ['Välj nivå'],
    },
  })
  assert.deepEqual(calls, [
    ['profile', db, { userId: owner, allowedProjectIds: [project.id] }, { projectId: project.id }],
    ['brief', { db, userId: owner, projectId: project.id }],
  ])
})

test('never starts a world read or releases data after cancellation or authority loss', async () => {
  const { read, calls, controller } = example()
  for (const bad of [null, {}, { ...project, id: null }, { ...project, slug: '' }])
    assert.deepEqual(await read(bad), {})
  assert.deepEqual(await read(project, ''), {})
  controller.abort()
  assert.deepEqual(await read(), {})
  assert.equal(calls.length, 0)
  const late = example()
  const pending = late.read()
  late.controller.abort()
  assert.deepEqual(await pending, {})
  const denied = example()
  denied.result.status = 'project_denied'
  assert.deepEqual(await denied.read(), {})
})

test('checks slug and id on the profile and all project scopes on the brief', async () => {
  for (const patch of [
    { projectId: null },
    { subject: { kind: 'project', id: owner } },
    { body: { scope: 'global' } },
    { body: { projectId: owner } },
    { supersededBy: 'other' },
    { producedAt: 'bad' },
  ]) {
    const { read, brief, view } = example()
    if (patch.body) Object.assign(brief.body, patch.body)
    else Object.assign(brief, patch)
    view.project.slug = 'different'
    assert.deepEqual(await read(), {})
  }
  const { read, view } = example()
  view.project.id = owner
  assert.equal((await read()).profile, undefined)
})

test('filters entire fields before truncation and caps each list', async () => {
  const { read, view, brief } = example()
  view.revision.profile.description = 'x'.repeat(500) + ' a@b.test'
  view.revision.profile.audience = 'a'.repeat(400)
  brief.body.situation = 'https://private.test'
  brief.body.whatChanged = [{ detail: 'x'.repeat(300) + ' hemlig' }]
  brief.body.recommendations = [null, { summary: {} }, ...['A', 'B', 'C'].map((summary) => ({ summary }))]
  brief.body.whatNeedsYou = null
  assert.deepEqual(await read(), {
    profile: { asOf, audience: 'a'.repeat(180) },
    brief: { asOf, recommendations: ['A', 'B'] },
  })
})

test('channel mix cannot justify unsupported growth claims', async () => {
  const { read, brief } = example()
  brief.body.whatChanged = [{ detail: 'total_followers is down 13% across the window' }]
  brief.body.recommendations = [{ summary: 'Tillväxtmomentumet är positivt.' }, { summary: 'Jämför format.' }]
  const { brief: report } = await read()
  assert.match(report.situation, /varje kanal/)
  assert.equal(report.whatChanged, undefined)
  assert.deepEqual(report.recommendations, ['Jämför format.'])
})
test('empty or failed source does not hide the other source', async () => {
  const { read, sources, brief } = example()
  sources.profile = () => {
    throw Error('unavailable')
  }
  brief.body.noMaterialChange = true
  brief.body.whatChanged = []
  assert.equal((await read()).brief.noMaterialChange, true)
  brief.body.sourcedFrom = []
  assert.equal((await read()).brief.noMaterialChange, undefined)
  const other = example()
  other.sources.brief = () => Promise.reject(Error('unavailable'))
  assert.deepEqual(await other.read(), {
    profile: { asOf, description: 'Verkstad', audience: 'Barn' },
  })
  other.view.revision = null
  assert.deepEqual(await other.read(), {})
})
