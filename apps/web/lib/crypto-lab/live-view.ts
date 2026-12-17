export const CRYPTO_PAIRS = ['BTC/USD', 'ETH/USD'] as const
export type CryptoPair = typeof CRYPTO_PAIRS[number]
export const MARKET_INTERVAL_MINUTES = 5
export const LIVE_POLL_MS = 30_000
const MAX_SNAPSHOT_AGE_MS = 150 * 60_000

export type MarketCandle = { time: number; open: number; high: number; low: number; close: number }
export type LiveMarket = { candles: MarketCandle[] }
export type TradeLevel = { label: 'Ingång' | 'Stop-loss' | 'Mål' | 'Utbrottsnivå'; price: number }
type PositionInput = { entryPrice: number; stopPrice: number; targetPrice: number; openedAt: string }
type AgentInput = {
  signal: string
  observedAt: string
  breakoutWatchPrice?: number
  agents: Array<{ name: string; verdict: string; evidence?: Record<string, number> }>
}
type PaperInput = {
  updatedAt: string
  halted: boolean
  positions: Record<string, PositionInput>
  agents: Record<string, AgentInput>
}
export type TradeView = {
  asOf: string
  plan: { observedAt: string; level: TradeLevel } | null
  active: { openedAt: string; levels: TradeLevel[] } | null
  analysisAvailable: boolean
  positionLevelsUnavailable?: boolean
}
export type LiveResponse = { market: LiveMarket | null; trades: TradeView | null }

export const isCryptoPair = (pair: unknown): pair is CryptoPair => CRYPTO_PAIRS.some(value => value === pair)
export const validPrice = (price: unknown): price is number =>
  typeof price === 'number' && Number.isFinite(price) && price > 0 && price < 1_000_000_000
export const isTradeSnapshotFresh = (asOf: string, now = Date.now()) => {
  const age = now - Date.parse(asOf)
  return age >= -60_000 && age <= MAX_SNAPSHOT_AGE_MS
}

// A plan is a watch condition from the last real demo review, not a queued order.
// This projection never calls the engine or generates a signal/fill.
export function toTradeView(state: PaperInput | null, pair: CryptoPair, now = Date.now()): TradeView | null {
  if (!state || !Number.isFinite(Date.parse(state.updatedAt))) return null
  const position = state.positions[pair]
  const active = position && validPrice(position.entryPrice) && validPrice(position.stopPrice) &&
    validPrice(position.targetPrice) && position.stopPrice < position.entryPrice && position.entryPrice < position.targetPrice &&
    Number.isFinite(Date.parse(position.openedAt)) ? {
      openedAt: position.openedAt,
      levels: [
        { label: 'Ingång' as const, price: position.entryPrice },
        { label: 'Stop-loss' as const, price: position.stopPrice },
        { label: 'Mål' as const, price: position.targetPrice },
      ],
    } : null
  const review = state.agents[pair]
  const agents = Array.isArray(review?.agents) ? review.agents : []
  const breakout = agents.find(agent => agent.name === 'Breakout Agent')
  const watchPrice = review?.breakoutWatchPrice ?? breakout?.evidence?.priorHigh
  const analysisAvailable = validPrice(watchPrice) && !!review && isTradeSnapshotFresh(review.observedAt, now)
  const verdict = (name: string) => agents.find(agent => agent.name === name)?.verdict
  const plan = analysisAvailable && isTradeSnapshotFresh(state.updatedAt, now) && !state.halted && !position &&
    Object.keys(state.positions).length < 2 && review.signal === 'WAIT' && verdict('Trend Agent') === 'BUY' &&
    breakout?.verdict === 'HOLD' && verdict('Volatility Agent') === 'PASS' && verdict('Risk Desk') === 'PASS'
    ? { observedAt: review.observedAt, level: { label: 'Utbrottsnivå' as const, price: watchPrice } }
    : null
  return { asOf: state.updatedAt, plan, active, analysisAvailable, positionLevelsUnavailable: !!position && !active }
}
