import { it, expect, vi, beforeEach } from 'vitest'
import { desktopCommand, excerpt } from '../atlas/voice-pilot/desktop-voice'
import { POST } from '../../app/api/atlas/desktop-voice/route'
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  owner: vi.fn(),
  stop: vi.fn(),
  allowed: vi.fn(),
  enabled: vi.fn(),
  tool: vi.fn(),
}))
vi.mock('@/lib/atlas/voice-pilot/owner-projects', () => ({ projectVoiceOwner: mocks.owner }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mocks.db }))
vi.mock('@/lib/governance/execution-stop', () => ({ resolveExecutionStop: mocks.stop }))
vi.mock('@/lib/atlas/isolation', () => ({ getAllowedProjectIds: mocks.allowed }))
vi.mock('@/lib/atlas/collectors/handlarborsen-marketplace', () => ({ HANDLARBORSEN_PROJECT_ID: 'hb' }))
vi.mock('@/lib/handlarborsen/distribution/atlas-strato-inbox', () => ({
  hbStratoInboxReadEnabled: mocks.enabled,
  handleHbStratoInboxTool: mocks.tool,
  HB_STRATO_INBOX_TOOL_NAMES: ['list', 'detail'],
}))
const id = '11111111-2222-3333-4444-555555555555'
function request(scope = 'strato', extra: Record<string, string> = {}, body?: string) {
  return POST(
    new Request('https://app.omniraos.se/api/atlas/desktop-voice', {
      method: 'POST',
      headers: {
        origin: 'https://app.omniraos.se',
        'sec-fetch-site': 'same-origin',
        'x-atlas-read': scope,
        ...extra,
      },
      body,
    }),
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.owner.mockResolvedValue('owner')
  mocks.stop.mockResolvedValue({ allowed: true, resolution: 'RESOLVED' })
  mocks.enabled.mockReturnValue(true)
  mocks.allowed.mockResolvedValue(['hb'])
  mocks.db.mockReturnValue({
    from(table: string) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        maybeSingle: async () => ({ data: { id: table === 'projects' ? 'hb' : 'conversation' } }),
      }
    },
  })
  mocks.tool.mockResolvedValue({ status: 'ok', messages: [{ id, from: 'A', subject: 'B', text: 'private' }] })
})
it.each([
  ['Hej Atlas, öppna kalkylatorn!', 'calculator'],
  ['Atlas, öppna Brave', 'browser'],
  ['Läs Gmail.', 'google'],
  ['Läs mina mail', 'choose'],
  ['läs mejl nummer två', 2],
  ['Läs Handlarbörsens mail', 'hb'],
  ['Läs Strato', 'webmail'],
  ['Höj volymen', 'up'],
  ['Hej Atlas, läs min privata inkorg!', 'google'],
  ['Hej Atlas, läs mina privata mejl.', 'google'],
  ['Hej Atlas, läs mina jobbmejl.', 'webmail'],
  ['Hej Atlas! Läs mina jobb mail.', 'webmail'],
  ['Atlas, läs företagets inkorg.', 'webmail'],
  ['Hej Atlas, läshandlarbörsens mejl.', 'hb'],
  ['Hej Atlas, höjvolymen.', 'up'],
  ['Hej Atlas, läs nummer två.', 2],
  ['Hej Atlas, läs nummer 4.', null],
  ['Hej, Adlas! Höj volymen.', null],
  ['Hej Atlas, läs Statoil.', null],
  ['Hej Atlas, läs mina jobbmejl och öppna Brave.', null],
  ['Hej Atlas, läs inte mina privata mejl.', null],
  ['Skicka mejl', null],
  ['öppna Brave och skriv', null],
  ['radera mejl', null],
  ['öppna https://exempel.se', null],
  ['läs mejl nummer fyra', null],
] as const)('strict command %s', (input, action) => expect(desktopCommand(input)).toBe(action))
it('bounds playback with explicit continuation', () => {
  const text = 'xyz'.repeat(800)
  const { spoken, rest } = excerpt(text)
  expect(spoken.length).toBeLessThan(330)
  expect(spoken.split(' …')[0] + rest).toBe(text)
})
it('denies foreign origins, bodies, arbitrary identifiers and scopes before auth', async () => {
  for (const r of [
    await request('strato', { origin: 'https://external.test' }),
    await request('strato', {}, 'payload'),
    await request('other'),
    await request('operator', { 'x-atlas-message': id }),
  ])
    expect(r.status).toBe(404)
  expect(mocks.owner).not.toHaveBeenCalled()
})
it('requires owner and resolved stop for every check, and mailbox permission for Strato', async () => {
  mocks.owner.mockResolvedValueOnce(null)
  expect((await request('operator')).status).toBe(404)
  mocks.stop.mockResolvedValueOnce({ allowed: true, resolution: 'UNKNOWN' })
  expect((await request()).status).toBe(404)
  mocks.allowed.mockResolvedValueOnce([])
  expect((await request()).status).toBe(404)
  mocks.enabled.mockReturnValue(false)
  expect((await request()).status).toBe(404)
  expect(await (await request('operator')).json()).toEqual({ ok: true, strato: false })
  expect(mocks.tool).not.toHaveBeenCalled()
})
it('returns only selected header fields from a real owned scope, without caching', async () => {
  const res = await request()
  expect(res.headers.get('cache-control')).toContain('no-store')
  expect(await res.json()).toEqual({ messages: [{ id, from: 'A', subject: 'B' }] })
  expect(mocks.tool).toHaveBeenCalledWith(
    'list',
    {},
    { userId: 'owner', allowedProjectIds: ['hb'] },
    'conversation',
    expect.anything(),
  )
})
it('fails closed on revocation and on a row outside the returned list', async () => {
  mocks.owner.mockResolvedValueOnce('owner').mockResolvedValueOnce(null)
  expect((await request()).status).toBe(404)
  expect((await request('strato', { 'x-atlas-message': id.replace('1', '2') })).status).toBe(404)
  expect(mocks.tool.mock.calls.every((c) => c[0] === 'list')).toBe(true)
})
it('only releases complete owner-selected text', async () => {
  for (const bodyAvailable of [false, true]) {
    mocks.tool
      .mockResolvedValueOnce({ status: 'ok', messages: [{ id }] })
      .mockResolvedValueOnce({ status: 'ok', bodyAvailable, body: 'private' })
    expect(await (await request('strato', { 'x-atlas-message': id })).json()).toEqual({
      body: bodyAvailable ? 'private' : null,
    })
  }
})
