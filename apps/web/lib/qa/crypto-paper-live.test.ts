import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { parseKrakenMarket } from '../crypto-lab/kraken-live'
import { isTradeSnapshotFresh, toTradeView } from '../crypto-lab/live-view'
import { GET } from '../../app/api/crypto-lab/live/route'

const mocks = vi.hoisted(() => ({ user: vi.fn(), read: vi.fn(), market: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.user } }) }))
vi.mock('@/lib/crypto-lab/paper-snapshot', () => ({ readAuthorizedPaperSnapshot: mocks.read }))
vi.mock('@/lib/crypto-lab/kraken-live', async importOriginal => ({
  ...(await importOriginal<typeof import('../crypto-lab/kraken-live')>()), readKrakenMarket: mocks.market,
}))

const now = Date.parse('2026-12-05T11:02:00Z')
const asOf = '2026-12-05T11:00:00.000Z'
const rows = [[1796468100, '119', '120', '118', '119.5'], [1796468400, '120', '124', '119', '122']]
const review = () => ({ signal: 'WAIT', observedAt: asOf, breakoutWatchPrice: 124, agents: [
  { name: 'Trend Agent', verdict: 'BUY' }, { name: 'Breakout Agent', verdict: 'HOLD' },
  { name: 'Volatility Agent', verdict: 'PASS' }, { name: 'Risk Desk', verdict: 'PASS' },
] })
const position = { openedAt: asOf, entryPrice: 120, stopPrice: 115, targetPrice: 130 }
const state = () => ({ updatedAt: asOf, halted: false, positions: {} as Record<string, typeof position>, agents: { 'BTC/USD': review() } })

it('bounds and validates Kraken OHLC, including the still-open five-minute candle', () => {
  const parsed = parseKrakenMarket({ error: [], result: { XXBTZUSD: rows } }, 'BTC/USD', now)
  const longHistory = Array.from({ length: 721 }, (_, i) => [1796468400 - (720 - i) * 300, ...rows[1].slice(1)])
  expect(parseKrakenMarket({ error: [], result: { XXBTZUSD: longHistory } }, 'BTC/USD', now).candles).toHaveLength(288)
  expect(parsed.candles[1]).toEqual({ time: 1796468400, open: 120, high: 124, low: 119, close: 122 })
  expect(() => parseKrakenMarket({ error: [], result: { XXBTZUSD: rows } }, 'ETH/USD', now)).toThrow('market_rows')
  expect(() => parseKrakenMarket({ error: [], result: { XXBTZUSD: rows } }, 'BTC/USD', now + 15 * 60_000)).toThrow('market_stale')
  expect(() => parseKrakenMarket({ error: [], result: { XXBTZUSD: [rows[1], rows[0]] } }, 'BTC/USD', now)).toThrow('market_candle')
  expect(() => parseKrakenMarket({ error: [], result: { XXBTZUSD: [rows[0], [rows[1][0], '120', '121', '119', '122']] } }, 'BTC/USD', now)).toThrow('market_candle')
})

it('keeps reference plans separate from accepted entries and uses the actual entry, stop and target', () => {
  const snapshot = state()
  expect(toTradeView(snapshot, 'BTC/USD', now)?.plan?.level).toEqual({ label: 'Utbrottsnivå', price: 124 })
  expect(toTradeView(snapshot, 'ETH/USD', now)).toMatchObject({ plan: null, active: null })
  snapshot.positions['BTC/USD'] = position
  expect(toTradeView(snapshot, 'BTC/USD', now)).toMatchObject({ plan: null, active: { levels: [
    { label: 'Ingång', price: 120 }, { label: 'Stop-loss', price: 115 }, { label: 'Mål', price: 130 },
  ] } })
  expect(toTradeView(snapshot, 'BTC/USD', now + 3 * 3_600_000)?.active).not.toBeNull()
})

it('suppresses plans on stale analysis, risk stop, existing entry signal and missing price evidence', () => {
  const snapshot = state()
  expect(isTradeSnapshotFresh(asOf, now + 3 * 3_600_000)).toBe(false)
  expect(toTradeView(snapshot, 'BTC/USD', now + 3 * 3_600_000)?.plan).toBeNull()
  snapshot.halted = true
  expect(toTradeView(snapshot, 'BTC/USD', now)?.plan).toBeNull()
  snapshot.halted = false
  snapshot.agents['BTC/USD'].signal = 'ENTER_LONG'
  expect(toTradeView(snapshot, 'BTC/USD', now)?.plan).toBeNull()
  snapshot.agents['BTC/USD'].signal = 'WAIT'
  snapshot.agents['BTC/USD'].breakoutWatchPrice = NaN
  expect(toTradeView(snapshot, 'BTC/USD', now)?.analysisAvailable).toBe(false)
})

describe('live graph API', () => {
  const req = (pair: string) => new NextRequest('https://omniraos.se/api/crypto-lab/live?pair=' + encodeURIComponent(pair))
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('PLATFORM_OPERATOR_EMAILS', 'operator@example.test')
  })
  afterEach(() => vi.unstubAllEnvs())
  it('does not fetch data for unsupported pairs, anonymous sessions or non-operators', async () => {
    expect((await GET(req('SOL/USD'))).status).toBe(400)
    mocks.user.mockResolvedValue({ data: { user: null }, error: null })
    expect((await GET(req('BTC/USD'))).status).toBe(401)
    mocks.user.mockResolvedValue({ data: { user: { id: 'guest', email: 'guest@example.test' } }, error: null })
    expect((await GET(req('ETH/USD'))).status).toBe(403)
    expect(mocks.market).not.toHaveBeenCalled()
    expect(mocks.read).not.toHaveBeenCalled()
  })
  it('uses the verified operator id, returns no-store and keeps snapshot data when the market is down', async () => {
    mocks.user.mockResolvedValue({ data: { user: { id: 'owner', email: 'operator@example.test' } }, error: null })
    mocks.read.mockResolvedValue(state())
    mocks.market.mockRejectedValue(new Error('network'))
    const response = await GET(req('BTC/USD'))
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await response.json()).toMatchObject({ market: null, trades: { asOf } })
    expect(mocks.read).toHaveBeenCalledWith(expect.anything(), 'owner')
  })
})
