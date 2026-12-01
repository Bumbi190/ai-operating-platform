// Real route, Anthropic adapter, ceiling, stop decision and spend boundary.
// Only identity/DB/ledger/SDK I/O is simulated. Never calls a live provider.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({
  paused: false, unavailable: false, malformed: false, rates: vi.fn(), create: vi.fn(), construct: vi.fn(),
  reserve: vi.fn(), release: vi.fn(), settle: vi.fn(), intent: vi.fn(), override: vi.fn(),
  rpc: vi.fn(), log: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth/platform-operator', () => ({
  resolvePlatformOperator: async () => ({ ok: true, userId: 'fixture-operator' }),
}))
vi.mock('@/lib/cost/spend-gate-flag', () => ({ isSpendGateEnforced: () => true }))
vi.mock('@/lib/cost/rates', () => ({ getRates: s.rates }))
vi.mock('@/lib/cost/advisory-override', () => ({ recordAdvisoryOverride: async () => {} }))
vi.mock('@/lib/cost/track', () => ({ logLlmCost: s.log }))
vi.mock('@/lib/cost/budget-gate', () => ({
  reserveSpend: s.reserve, settleSpend: s.settle, releaseSpend: s.release,
  markSpendDispatchIntent: s.intent, openOverrideReservation: s.override,
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: s.rpc,
    from: () => ({ select: () => ({ eq: () => ({
      limit: () => ({ maybeSingle: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null }) }),
      maybeSingle: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111' }, error: null }),
    }) }) }),
  }),
}))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    constructor(options: unknown) { s.construct(options) }
    messages = { create: s.create }
  },
}))
import { POST } from '@/app/api/system/provider-check/anthropic/smoke/route'
const req = () => new Request('https://fixture.invalid/api/system/provider-check/anthropic/smoke', {
  method: 'POST', headers: { origin: 'https://fixture.invalid' },
})
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv('ANTHROPIC_API_KEY', 'fixture-key')
  s.paused = s.unavailable = s.malformed = false
  s.rates.mockReset(); s.rates.mockResolvedValue({ usd_sek: 10 })
  s.reserve.mockResolvedValue({ allowed: true, wouldAllow: true, advisoryOverride: false, reason: 'ok', reservationId: 'fixture-res', headroomSek: 700 })
  s.intent.mockResolvedValue(true); s.override.mockResolvedValue('fixture-override')
  s.release.mockResolvedValue(undefined); s.settle.mockResolvedValue(undefined); s.log.mockResolvedValue(undefined)
  s.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'READY' }], usage: { input_tokens: 12, output_tokens: 4 } })
  s.rpc.mockImplementation(async (name: string, args: unknown) => {
    expect(name).toBe('stop_state'); expect(args).toEqual({ p_project_id: null })
    return s.unavailable ? { data: null, error: { message: 'synthetic unavailable' } }
      : { data: [s.malformed ? { global_paused: 'false' } : { global_paused: s.paused, project_found: false }], error: null }
  })
})
afterEach(() => vi.unstubAllEnvs())
describe('explicit paid smoke follows global execution authority and a pinned ceiling', () => {
  it.each(['paused', 'unavailable', 'malformed'] as const)('does not instantiate or dispatch the SDK when stop state is %s', async mode => {
    s[mode] = true
    const response = await POST(req())
    expect({ status: response.status, providerCalls: s.create.mock.calls.length, sdk: s.construct.mock.calls.length }).toEqual({ status: 503, providerCalls: 0, sdk: 0 })
    expect(s.reserve).toHaveBeenCalledTimes(1)
    expect(s.intent).toHaveBeenCalledTimes(1)
    expect(s.release).toHaveBeenCalledTimes(1)
    expect(s.settle).not.toHaveBeenCalled()
    expect(s.log).not.toHaveBeenCalled()
  })
  it('refuses repricing above the disclosed ceiling before reserving or constructing a provider', async () => {
    s.rates.mockResolvedValueOnce({ usd_sek: 10 }).mockResolvedValueOnce({ usd_sek: 100 })
    const response = await POST(req())
    expect({ status: response.status, providerCalls: s.create.mock.calls.length, reservations: s.reserve.mock.calls.length }).toEqual({ status: 503, providerCalls: 0, reservations: 0 })
    expect(s.construct).not.toHaveBeenCalled()
    expect(s.release).not.toHaveBeenCalled()
    expect(s.settle).not.toHaveBeenCalled()
  })
  it('still permits one capped, governed diagnostic with clear stop state', async () => {
    const response = await POST(req())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'inference_verified', inferenceVerified: true })
    expect(s.create).toHaveBeenCalledTimes(1)
    expect(s.construct).toHaveBeenCalledTimes(1)
    expect(s.construct).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 0 }))
    expect(s.reserve).toHaveBeenCalledTimes(1)
    const reservation = s.reserve.mock.calls[0][0]
    expect(reservation.estimatedSek).toBeGreaterThan(0)
    expect(reservation.estimatedSek).toBeLessThanOrEqual(3)
    expect(reservation.idempotencyKey).toBe('omnira-anthropic-production-smoke-20261023-v1')
    expect(s.release).not.toHaveBeenCalled()
    expect(s.settle).toHaveBeenCalledTimes(1)
  })
})

import { approvedSpendWithin } from '@/lib/cost/approved-spend'
import { ceilToLedgerScale, tokenWindowCeiling } from '@/lib/cost/spend-ceiling'

describe('the three-SEK cap at ledger precision', () => {
  const request = { model: 'claude-haiku-4-5-20251001', max_tokens: 24 }
  it('accepts exactly 3 SEK and refuses any higher estimate; rounding cannot lift an accepted amount above 3', () => {
    for (const amount of [2.9999, 2.99995, 2.9999999999999996, 3]) {
      expect(approvedSpendWithin(amount, 3)).toBe(true)
      expect(ceilToLedgerScale(amount)).toBeLessThanOrEqual(3)
      expect(ceilToLedgerScale(amount)).toBeGreaterThanOrEqual(amount)
    }
    for (const amount of [3.0000000000000004, 3.00001, 3.0001, NaN, Infinity, 0, -1])
      expect(approvedSpendWithin(amount, 3)).toBe(false)
  })
  it.each([{ target: 2.99995, allowed: true }, { target: 3.00001, allowed: false }])('actual route reprices to $target with allowed=$allowed', async ({ target, allowed }) => {
    const unit = tokenWindowCeiling(request.model, request.max_tokens, { usd_sek: 1 })
    expect(unit.ok).toBe(true)
    if (!unit.ok) throw Error('Fixture model must be bounded')
    const rates = { usd_sek: target / unit.sek }
    const computed = tokenWindowCeiling(request.model, request.max_tokens, rates)
    expect(computed.ok).toBe(true)
    if (!computed.ok) throw Error('Fixture model must be bounded')
    expect(computed.sek).toBeCloseTo(target, 10)
    s.rates.mockResolvedValueOnce({ usd_sek: 10 }).mockResolvedValueOnce(rates)
    const response = await POST(req())
    expect(response.status).toBe(allowed ? 200 : 503)
    expect(s.create).toHaveBeenCalledTimes(allowed ? 1 : 0)
    expect(s.reserve).toHaveBeenCalledTimes(allowed ? 1 : 0)
    if (allowed) expect(s.reserve.mock.calls[0][0].estimatedSek).toBe(3)
    else expect(s.construct).not.toHaveBeenCalled()
  })
})
