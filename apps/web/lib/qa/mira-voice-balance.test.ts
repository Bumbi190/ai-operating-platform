import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  stop: vi.fn(),
  admin: vi.fn(),
  request: vi.fn(),
}))
vi.mock('@/lib/governance/execution-stop', () => ({ resolveExecutionStop: mocks.stop }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mocks.admin }))

import { GET } from '@/app/api/media/cron/mira-voice-balance/route'

// Disposable recipient only. No signing material, workspace keys or balances from live systems.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 })
const recipient = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
const endpoint = 'https://ai-operating-platform-web.vercel.app/api/media/cron/mira-voice-balance'
const cron = 'fixture-cron-only'
const provider = 'fixture-provider-only'
const subscription = {
  status: 'active', character_count: 2471, character_limit: 9684,
  next_character_count_reset_unix: 1900000000, max_credit_limit_extension: 0,
  open_invoices: [{ private_field: 'do-not-echo' }],
}
function call(query = '?recipient=' + recipient, origin = endpoint, token = cron) {
  return GET(new Request(origin + query, {
    headers: token ? { authorization: 'Bearer ' + token } : {},
  }))
}

function checkPublicText(text: string) {
  for (const hidden of [cron, provider, 'do-not-echo', 'character_count', 'open_invoices', 'character_limit']) {
    expect(text).not.toContain(hidden)
  }
}

async function unpack(response: Response) {
  const text = await response.text()
  checkPublicText(text)
  const envelope = JSON.parse(text)
  expect(envelope).toEqual({ sealed: expect.stringMatching(/^[A-Za-z0-9_-]+$/) })
  const body = privateDecrypt({
    key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
  }, Buffer.from(envelope.sealed, 'base64url')).toString('utf8')
  checkPublicText(body)
  expect(mocks.request).toHaveBeenCalledOnce()
  const [url, options] = mocks.request.mock.calls[0]
  expect(String(url)).toBe('https://api.elevenlabs.io/v1/user/subscription')
  expect(options.method ?? 'GET').toBe('GET')
  expect(options.body).toBeUndefined()
  expect(options.redirect).toBe('error')
  expect(options.cache).toBe('no-store')
  const headers = new Headers(options.headers)
  expect(headers.get('xi-api-key')).toBe(provider)
  expect(headers.has('authorization')).toBe(false)
  return JSON.parse(body)
}

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', cron)
  vi.stubEnv('ELEVENLABS_API_KEY', provider)
  vi.stubEnv('VERCEL_ENV', 'production')
  mocks.stop.mockReset().mockResolvedValue({ allowed: true })
  mocks.admin.mockReset().mockReturnValue({})
  vi.stubGlobal('fetch', mocks.request.mockReset())
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Mira read-only voice allowance', () => {
  it.each([
    'no authorization', 'wrong authorization', 'missing secret', 'preview', 'wrong origin',
    'no recipient', 'invalid recipient', 'duplicate recipient', 'extra parameter', 'paused', 'no provider key',
  ])('does not disclose a balance or contact a provider for %s', async which => {
    if (which === 'missing secret') vi.stubEnv('CRON_SECRET', '')
    if (which === 'preview') vi.stubEnv('VERCEL_ENV', 'preview')
    if (which === 'paused') mocks.stop.mockResolvedValue({ allowed: false })
    if (which === 'no provider key') vi.stubEnv('ELEVENLABS_API_KEY', '')
    const response = await call(
      which === 'no recipient' ? '' : which === 'invalid recipient' ? '?recipient=invalid'
        : which === 'duplicate recipient' ? '?recipient=' + recipient + '&recipient=' + recipient
        : which === 'extra parameter' ? '?recipient=' + recipient + '&other=1' : undefined,
      which === 'wrong origin' ? endpoint.replace('ai-operating-platform-web.vercel.app', 'preview.example.test') : endpoint,
      which === 'no authorization' ? '' : which === 'wrong authorization' ? 'wrong' : cron,
    )
    const text = await response.text()
    checkPublicText(text)
    expect(text).not.toContain('sealed')
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it.each([
    [0, 'disabled'], [1000000, 'enabled'], ['unlimited', 'enabled'], [undefined, 'unknown'],
  ] as const)('reports only unused included credits for extension %s', async (extension, overage) => {
    mocks.request.mockResolvedValue(Response.json({ ...subscription, max_credit_limit_extension: extension }))
    expect(await unpack(await call())).toEqual({
      state: 'ok', used: 2471, limit: 9684, remaining: 7213, overage,
      reset: subscription.next_character_count_reset_unix, at: expect.any(Number),
    })
  })

  it('does not treat overage capacity as available credits', async () => {
    mocks.request.mockResolvedValue(Response.json({
      ...subscription, character_count: 10000, max_credit_limit_extension: 'unlimited',
      next_character_count_reset_unix: null,
    }))
    expect(await unpack(await call())).toMatchObject({ state: 'ok', remaining: 0, reset: null })
  })

  it.each([401, 403, 429, 500])('seals only a status for HTTP %i with no retry', async status => {
    mocks.request.mockResolvedValue(Response.json({ detail: 'do-not-echo' }, { status }))
    expect(await unpack(await call())).toEqual({
      state: status === 401 || status === 403 ? 'denied' : 'unavailable', at: expect.any(Number),
    })
  })

  it.each(['transport error', 'invalid JSON', 'missing usage', 'negative usage', 'string limit'])(
    'returns unavailable for %s without provider details', async which => {
      if (which === 'transport error') mocks.request.mockRejectedValue(new Error('do-not-echo'))
      else if (which === 'invalid JSON') mocks.request.mockResolvedValue(new Response('do-not-echo'))
      else mocks.request.mockResolvedValue(Response.json({
        ...subscription,
        character_count: which === 'missing usage' ? undefined : which === 'negative usage' ? -1 : 2471,
        character_limit: which === 'string limit' ? '9684' : 9684,
      }))
      expect(await unpack(await call())).toEqual({ state: 'unavailable', at: expect.any(Number) })
    },
  )
})
