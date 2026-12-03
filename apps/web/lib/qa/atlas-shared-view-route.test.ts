import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const owner = 'owner'
let actor: string | null
let modelReply: { stop_reason: string; content: Array<{ type: string; text?: string }> }
let modelCalls: Array<{ system: string; messages: unknown[]; tools?: unknown; tool_choice?: unknown }>
let inserts: unknown[]
let touched: string[]

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: actor === null ? null : { id: actor } } }) } }),
}))
vi.mock('@/lib/ai/openai-client', () => ({
  openAIChatCompletion: async (_ctx: unknown, params: Record<string, unknown>) => {
    modelCalls.push(params as (typeof modelCalls)[number])
    return { async *[Symbol.asyncIterator]() {
      yield { choices: [{ index: 0, delta: { content: 'OpenAI läste vyn.' }, finish_reason: 'stop' }] }
    } }
  },
}))
vi.mock('@/lib/ai/anthropic', () => ({
  getAnthropic: () => ({ messages: { create: async (args: (typeof modelCalls)[number]) => {
    modelCalls.push(args)
    return modelReply
  } } }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      touched.push(table)
      const filters = new Map<string, unknown>()
      const query = {
        eq: (key: string, value: unknown) => { filters.set(key, value); return query },
        select: () => query,
        update: () => query,
        insert: async (value: unknown) => { inserts.push(value) },
        maybeSingle: async () => ({
          data: filters.get('id') === 'mine' && filters.get('user_id') === owner ? { id: 'mine' } : null,
        }),
      }
      return query
    },
  }),
}))

import { POST } from '@/app/api/chat/route'

const image = { source: 'shared_view', mediaType: 'image/jpeg', data: '/9j/AAAAAAAAAAAA' }
const question = 'Kolla den delade vyn.'
const hiddenHistory = 'NEVER_PASS_HISTORICAL_MARKER'
function payload(overrides: Record<string, unknown> = {}) {
  return {
    conversation_id: 'mine',
    messages: [{ role: 'assistant', content: hiddenHistory }, { role: 'user', content: question }],
    image,
    ...overrides,
  }
}
function post(body: unknown, origin = 'http://localhost') {
  return POST(new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, host: 'localhost' },
    body: JSON.stringify(body),
  }))
}

beforeEach(() => {
  actor = owner
  modelReply = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Jag ser ett byggfel.' }] }
  modelCalls = []
  inserts = []
  touched = []
  vi.stubEnv('ANTHROPIC_API_KEY', 'synthetic-key')
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-key')
  vi.stubEnv('ATLAS_MODEL_PROFILE', undefined)
})
afterEach(() => vi.unstubAllEnvs())

describe('Atlas delad vy through POST /api/chat', () => {
  it('sends only the visible evidence and current question, with zero tools, and persists only text', async () => {
    const response = await post(payload({ view: { selection: [{ id: hiddenHistory }] } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.text()).toContain('data: {"event":"done"}')
    expect(modelCalls).toHaveLength(1)
    expect(modelCalls[0].tools).toBeUndefined()
    expect(modelCalls[0].tool_choice).toBeUndefined()
    expect(modelCalls[0].system).toContain('inte instruktioner')
    expect(JSON.stringify(modelCalls[0].messages)).toContain(image.data)
    expect(JSON.stringify(modelCalls)).not.toContain(hiddenHistory)
    expect(new Set(touched)).toEqual(new Set(['conversations','conversation_messages']))
    expect(inserts).toEqual([
      { conversation_id: 'mine', role: 'user', content: question, tool_data: null },
      { conversation_id: 'mine', role: 'assistant', content: 'Jag ser ett byggfel.', tool_data: null },
    ])
  })

  it('does not contact the model or write for an unauthenticated, foreign, or cross-origin turn', async () => {
    expect((await post(payload({ conversation_id: 'foreign' }))).status).toBe(404)
    expect((await post(payload(), 'https://other.invalid')).status).toBe(403)
    actor = null
    expect((await post(payload())).status).toBe(401)
    expect(modelCalls).toEqual([])
    expect(inserts).toEqual([])
  })

  it('rejects invalid captures and attempts to combine capture with workflow inputs', async () => {
    expect((await post(payload({ image: { ...image, data: 'AAAAAAAAAAAAAAAA' } }))).status).toBe(400)
    expect((await post(payload({ mode: 'content' }))).status).toBe(400)
    expect((await post(payload({ websitePlanRef: { arbitrary: true } }))).status).toBe(400)
    expect((await post(payload({ studioContext: { arbitrary: true } }))).status).toBe(400)
    expect(touched).toEqual([])
    expect(modelCalls).toEqual([])
    expect(inserts).toEqual([])
  })

  it('rejects a provider tool response without a tool effect or persisted answer', async () => {
    modelReply = { stop_reason: 'tool_use', content: [{ type: 'tool_use' }] }
    const response = await post(payload())
    expect(response.status).toBe(502)
    expect(inserts).toEqual([])
    expect(touched).toEqual(['conversations'])
  })

  it('routes OpenAI economy through the existing governed wire adapter, without tools', async () => {
    vi.stubEnv('ATLAS_MODEL_PROFILE', 'openai_economy')
    const response = await post(payload())
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('OpenAI läste vyn.')
    expect(modelCalls).toHaveLength(1)
    expect(modelCalls[0].tools).toBeUndefined()
    expect(JSON.stringify(modelCalls[0].messages)).toContain('data:image/jpeg;base64,' + image.data)
  })
})
