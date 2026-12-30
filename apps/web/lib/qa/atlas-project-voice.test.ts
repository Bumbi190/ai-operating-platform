import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'
import {
  wakePhrase,
  commandFor,
  formatReading,
  projects,
  type Reading,
} from '../atlas/voice-pilot/project-commands'
import { liveProjectTools } from '../atlas/voice-pilot/project-live-tools'
import { readProject, projectVoiceOwner, readOwnerProjectScope } from '../atlas/voice-pilot/owner-projects'
import { serveOwnerGeminiVoice } from '../atlas/voice-pilot/owner-gemini-stream'
import { GET } from '../../app/api/atlas/project-voice/route'

const fake = vi.hoisted(() => ({ db: vi.fn(), access: vi.fn(), decision: vi.fn(), socket: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: fake.db }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.db }))
vi.mock('@/lib/governance/execution-stop', () => ({ resolveExecutionStop: fake.decision }))
vi.mock('@/lib/atlas/voice-pilot/access', () => ({ resolveAtlasVoiceAccess: fake.access }))
vi.mock('ws', () => ({
  default: class {
    constructor() {
      return fake.socket()
    }
  },
}))

const row: Reading = {
  project: 'familje-stunden',
  measuredAt: '2026-01-03T03:00:00Z',
  running: 0,
  failed24h: null,
  pending: 1,
  subscriptions: { active: 7, createdMonthToDate: 0, asOf: '2026-01-02' },
}
const call = (id: string) => ({ id, name: 'read_project_status', args: { project: row.project } })
const signal = () => new AbortController().signal
const filters: string[] = []
let role = 'owner',
  scope = ['A'],
  revoked: string | null = null,
  archived = false
function db() {
  return {
    from(table: string) {
      const chain: any = {
        eq: (key: string, v: string) => {
          filters.push([table, key, v].join('/'))
          return chain
        },
        in: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        abortSignal: () => chain,
        select: () => chain,
        maybeSingle: async () => ({
          data:
            table === 'projects'
              ? { id: 'A', project_lifecycle: archived ? { state: 'archived' } : null }
              : table === 'omnira_organization_memberships'
                ? { role, revoked_at: revoked }
                : {
                    snapshot_date: '2026-01-02',
                    active_subscribers: 7,
                    new_subscribers: null,
                    private: 'forbidden',
                  },
        }),
        then: (ok: (x: object) => void) =>
          ok({ count: table === 'runs' ? 0 : 2, data: scope.map((id) => ({ id })) }),
      }
      return chain
    },
  }
}
beforeEach(() => {
  vi.stubEnv('ATLAS_GEMINI_RUNTIME_OWNER_USER_ID', 'test-owner')
  fake.access.mockResolvedValue({ userId: 'test-owner' })
  fake.decision.mockResolvedValue({ resolution: 'RESOLVED', allowed: true })
  fake.db.mockImplementation(db)
  role = 'owner'
  revoked = null
  scope = ['A']
  archived = false
  filters.length = 0
})
describe('owner project readings', () => {
  it('uses the owner and project boundary for every table, preserves unknowns and omits internal identifiers', async () => {
    const result = await readProject('test-owner', row.project, signal())
    expect(result).toMatchObject({
      running: 0,
      pending: 2,
      subscriptions: { createdMonthToDate: null, active: 7 },
    })
    expect(JSON.stringify(result)).not.toMatch(/forbidden|test-owner|"A"/)
    for (const entry of [
      'projects/owner_id/test-owner',
      'projects/slug/familje-stunden',
      'runs/project_id/A',
      'approvals/project_id/A',
      'revenue_snapshots/project_id/A',
    ])
      expect(filters).toContain(entry)
  })
  it('shares one fail-closed read-only project scope for authenticated owner assistance', async () => {
    expect(await readOwnerProjectScope(db() as any, 'test-owner', signal())).toEqual(['A'])
    expect(fake.decision).toHaveBeenLastCalledWith(expect.anything(), { context: 'OPERATOR_INTERACTIVE' })
    scope = []
    expect(await readOwnerProjectScope(db() as any, 'test-owner', signal())).toEqual([])
    expect(await readOwnerProjectScope(db() as any, 'someone-else', signal())).toBeNull()
    expect(await readOwnerProjectScope(db() as any, 'test-owner', AbortSignal.abort())).toBeNull()
    fake.decision.mockResolvedValue({ resolution: 'UNKNOWN', allowed: true })
    expect(await readOwnerProjectScope(db() as any, 'test-owner', signal())).toBeNull()
    fake.decision.mockResolvedValue({ resolution: 'RESOLVED', allowed: false })
    expect(await readOwnerProjectScope(db() as any, 'test-owner', signal())).toBeNull()
    fake.decision.mockResolvedValue({ resolution: 'RESOLVED', allowed: true })
    revoked = 'now'
    expect(await readOwnerProjectScope(db() as any, 'test-owner', signal())).toBeNull()
  })
  it('rejects collaborators, revoked and other owners', async () => {
    role = 'collaborator'
    expect(await projectVoiceOwner()).toBeNull()
    role = 'owner'
    revoked = 'now'
    expect(await projectVoiceOwner()).toBeNull()
    revoked = null
    expect(await projectVoiceOwner('someone-else')).toBeNull()
  })
  it('stops before counting on failed authority, changed project ownership, archive or unknown slug', async () => {
    scope = []
    expect(await readProject('test-owner', row.project, signal())).toBeNull()
    scope = ['B']
    expect(await readProject('test-owner', row.project, signal())).toBeNull()
    scope = ['A']
    archived = true
    expect(await readProject('test-owner', row.project, signal())).toBeNull()
    archived = false
    expect(await readProject('test-owner', 'outside', signal())).toBeNull()
    fake.decision.mockResolvedValue({ resolution: 'UNKNOWN', allowed: true })
    expect(await readProject('test-owner', row.project, signal())).toBeNull()
    expect(filters.some((x) => x.startsWith('runs/'))).toBe(false)
  })
  it('does not disclose results on revocation between query and return', async () => {
    fake.access
      .mockResolvedValueOnce({ userId: 'test-owner' })
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
    expect(await readProject('test-owner', row.project, signal())).toBeNull()
  })
  it('requires a same-origin explicit request and emits private responses', async () => {
    const url = 'https://app.omniraos.se/api/atlas/project-voice?project=gainpilot'
    const headers = { 'sec-fetch-site': 'same-origin', 'x-atlas-read': 'project' }
    expect((await GET(new Request(url))).status).toBe(404)
    expect((await GET(new Request(url + '&project=gainpilot', { headers }))).status).toBe(404)
    const good = await GET(new Request(url, { headers }))
    expect(good.status).toBe(200)
    expect(good.headers.get('Cache-Control')).toContain('no-store')
    role = 'collaborator'
    expect((await GET(new Request(url, { headers }))).status).toBe(404)
  })
})
describe('local Swedish commands', () => {
  it('uses the Swedish local speech transcription and ignores speech outside the follow-up window', () => {
    expect(wakePhrase('Hur går det för GainPilot?', false)).toBeNull()
    expect(wakePhrase('Hej Atlas!', false)).toBe('Hej')
    expect(commandFor(wakePhrase('Hej, Atlas. Hur går det för familjestunden?', false)!)).toEqual({
      kind: 'status',
      slug: row.project,
    })
    expect(commandFor(wakePhrase('Hur många nya?', true)!, row.project)).toEqual({
      kind: 'subscriptions',
      slug: row.project,
    })
  })
  it('can select every listed project, ask follow-ups or request clarification', () => {
    for (const p of projects) expect(commandFor('Öppna ' + p.name)).toEqual({ kind: 'open', slug: p.slug })
    expect(commandFor('Hur går det för familje stunden?')).toEqual({ kind: 'status', slug: row.project })
    expect(commandFor('Hur många nya prenumeranter?', row.project)).toEqual({
      kind: 'subscriptions',
      slug: row.project,
    })
    expect(commandFor('Hur många nya prenumeranter?').kind).toBe('choose')
    expect(commandFor('GainPilot och The Prompt').kind).toBe('choose')
    expect(commandFor('Radera GainPilot').kind).toBe('unsupported')
    expect(commandFor('Öppna https://example.com').kind).toBe('unsupported')
    expect(commandFor('Avsluta samtalet').kind).toBe('stop')
  })
  it('does not invent zeroes or describe monthly data as daily', () => {
    expect(formatReading(row, true)).toMatch(/2026-01-02.*månadens början.*0/)
    expect(formatReading(row, false)).toContain('okänt')
    expect(formatReading({ ...row, subscriptions: null }, true)).toContain('saknar')
  })
})
describe('Gemini project calls', () => {
  it('returns correlated responses and refuses replay or arbitrary actions', async () => {
    const read = vi.fn(async () => row)
    const tools = liveProjectTools(read, signal())
    expect(await tools.respond([call('one')])).toEqual({
      toolResponse: { functionResponses: [{ name: call('one').name, id: 'one', response: { result: row } }] },
    })
    expect(await tools.respond([call('one')])).toBeNull()
    expect(await tools.respond([{ ...call('two'), name: 'send_mail' }])).toBeNull()
    await tools.respond([{ ...call('three'), args: { project: 'outside' } }])
    await tools.respond([{ ...call('four'), args: { project: 'gainpilot', sql: 'anything' } }])
    expect(read).toHaveBeenCalledTimes(1)
  })
  it('cancels a pending tool and bounds repeated access', async () => {
    const read = vi.fn(async () => row)
    const tools = liveProjectTools(read, signal())
    const pending = tools.respond([call('one')])
    tools.cancel(['one'])
    expect(await pending).toBeNull()
    for (let i = 0; i < 8; i++) await tools.respond([call(String(i))])
    expect(read).toHaveBeenCalledTimes(6)
  })
  it('does not expose internal failures or misbound responses', async () => {
    const tools = liveProjectTools(
      vi
        .fn()
        .mockRejectedValueOnce(Error('secret'))
        .mockResolvedValueOnce({ ...row, project: 'other' }),
      signal(),
    )
    const data = await tools.respond([call('1'), call('2')])
    expect(JSON.stringify(data)).not.toMatch(/other|secret/)
    expect(JSON.stringify(data)).toContain('unavailable')
  })
  it.each([false, true])(
    'negotiates tools only by opt-in (%s) and plays audio after lookup',
    async (enabled) => {
      const socket = () =>
        Object.assign(new EventEmitter(), {
          readyState: 1,
          bufferedAmount: 0,
          send: vi.fn(),
          close: vi.fn(),
          terminate: vi.fn(),
        })
      const browser = socket(),
        upstream = socket()
      fake.socket.mockReturnValue(upstream)
      const read = vi.fn(async () => row)
      const done = serveOwnerGeminiVoice(browser as any, 'test', Date.now() + 5000, signal(), {
        phone: true,
        read: enabled ? read : undefined,
      })
      const frame = (m: object) => upstream.emit('message', Buffer.from(JSON.stringify(m)))
      upstream.emit('open')
      expect(!!JSON.parse(upstream.send.mock.calls[0][0]).setup.tools).toBe(enabled)
      frame({ setupComplete: {} })
      frame({ serverContent: { turnComplete: true } })
      browser.emit('message', Buffer.alloc(4000), true)
      if (enabled) {
        frame({ toolCall: { functionCalls: [call('live')] } })
        await vi.waitFor(() =>
          expect(upstream.send.mock.calls.some(([s]) => JSON.parse(s).toolResponse)).toBe(true),
        )
        expect(browser.close).not.toHaveBeenCalled()
      }
      frame({
        serverContent: {
          modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AAA=' } }] },
          turnComplete: true,
        },
      })
      expect(browser.send).toHaveBeenCalledWith(Buffer.alloc(2), { binary: true })
      expect(read).toHaveBeenCalledTimes(enabled ? 1 : 0)
      browser.emit('close')
      await done
    },
  )
})
