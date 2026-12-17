import 'server-only'
import { MARKET_INTERVAL_MINUTES, validPrice, type CryptoPair, type LiveMarket, type MarketCandle } from './live-view'

const KRAKEN_PAIRS = {
  'BTC/USD': { query: 'XBTUSD', result: ['XXBTZUSD', 'XBTUSD'] },
  'ETH/USD': { query: 'ETHUSD', result: ['XETHZUSD', 'ETHUSD'] },
} satisfies Record<CryptoPair, { query: string; result: string[] }>
const candleSeconds = MARKET_INTERVAL_MINUTES * 60
// 24 hours of five-minute candles. No fills, account data or order endpoints.
const maxCandles = 288

export function parseKrakenMarket(input: unknown, pair: CryptoPair, now = Date.now()): LiveMarket {
  const payload = input as { error?: unknown; result?: Record<string, unknown> } | null
  if (!Array.isArray(payload?.error) || payload.error.length || !payload.result) throw new Error('market_response')
  const rows = KRAKEN_PAIRS[pair].result.map(key => payload.result?.[key]).find(Array.isArray)
  // The actual feed may include 720 closed rows plus the running candle.
  if (!rows || rows.length < 2 || rows.length > 721) throw new Error('market_rows')
  const latestPossible = Math.floor(now / (candleSeconds * 1000)) * candleSeconds
  const candles: MarketCandle[] = []
  for (const row of rows.slice(-maxCandles)) {
    if (!Array.isArray(row) || row.length < 5 || row.slice(0, 5).some(value =>
      !(typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')))) throw new Error('market_candle')
    const [time, open, high, low, close] = row.slice(0, 5).map(Number)
    if (!Number.isSafeInteger(time) || time <= 0 || time % candleSeconds !== 0 || time > latestPossible ||
      time <= (candles.at(-1)?.time ?? 0) || !validPrice(open) || !validPrice(high) || !validPrice(low) ||
      !validPrice(close) || high < Math.max(open, close) || low > Math.min(open, close)) throw new Error('market_candle')
    candles.push({ time, open, high, low, close })
  }
  if (latestPossible - candles.at(-1)!.time >= candleSeconds * 2) throw new Error('market_stale')
  return { candles }
}

export async function readKrakenMarket(pair: CryptoPair, fetcher = fetch): Promise<LiveMarket> {
  const url = new URL('https://api.kraken.com/0/public/OHLC')
  url.searchParams.set('pair', KRAKEN_PAIRS[pair].query)
  url.searchParams.set('interval', String(MARKET_INTERVAL_MINUTES))
  const response = await fetcher(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(7_000),
    redirect: 'error',
    next: { revalidate: 25 },
  })
  if (!response.ok) throw new Error('market_http')
  return parseKrakenMarket(await response.json(), pair)
}
