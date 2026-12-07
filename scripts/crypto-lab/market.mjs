// Public, read-only Kraken Spot REST market data. No private API code.
import { POLICY } from './config.mjs'

const BASE = 'https://api.kraken.com/0/public'
function positive(value, name) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) throw new Error('INVALID_MARKET_' + name)
  return n
}
async function publicJson(path, fetcher = fetch) {
  const timeout = AbortSignal.timeout(12_000)
  const response = await fetcher(BASE + path, { signal: timeout, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error('MARKET_HTTP_' + response.status)
  const payload = await response.json()
  if (!payload || !Array.isArray(payload.error) || payload.error.length) {
    throw new Error('MARKET_API_ERROR_' + String(payload?.error?.join(',') || 'UNKNOWN').slice(0, 90))
  }
  return payload.result
}
function firstPair(result) {
  const key = Object.keys(result).find(k => k !== 'last')
  if (!key || !result[key]) throw new Error('MARKET_PAIR_MISSING')
  return result[key]
}
export function parseCandles(result, nowMs = Date.now(), policy = POLICY) {
  const rows = firstPair(result)
  if (!Array.isArray(rows)) throw new Error('MARKET_CANDLE_ARRAY_MISSING')
  const seconds = policy.intervalMinutes * 60
  const candles = rows.map((row) => {
    if (!Array.isArray(row) || row.length < 7) throw new Error('MARKET_CANDLE_INVALID')
    const start = Number(row[0])
    const open = positive(row[1], 'OPEN')
    const high = positive(row[2], 'HIGH')
    const low = positive(row[3], 'LOW')
    const close = positive(row[4], 'CLOSE')
    const volume = Number(row[6])
    if (!Number.isSafeInteger(start) || !Number.isFinite(volume) || volume < 0 ||
        high < Math.max(open, close) || low > Math.min(open, close)) throw new Error('MARKET_CANDLE_INCONSISTENT')
    return { start, open, high, low, close, volume }
  }).filter(c => (c.start + seconds) * 1000 <= nowMs - 2_000)
  // Kraken's last OHLC row is not a closed candle. Filter by close time, not array index.
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].start !== candles[i - 1].start + seconds)
      throw new Error('MARKET_GAP_OR_DUPLICATE')
  }
  if (candles.length < policy.minCandles) throw new Error('MARKET_INSUFFICIENT_HISTORY')
  if (nowMs - (candles.at(-1).start + seconds) * 1000 > policy.maxCandleAgeMs)
    throw new Error('MARKET_DATA_STALE')
  return candles
}
export function parseQuote(result, observedAt = Date.now(), policy = POLICY) {
  const v = firstPair(result)
  const ask = positive(v?.a?.[0], 'ASK')
  const bid = positive(v?.b?.[0], 'BID')
  if (ask < bid) throw new Error('MARKET_INVERTED_SPREAD')
  const spreadRate = (ask - bid) / ask
  if (spreadRate > policy.maxSpreadRate) throw new Error('MARKET_SPREAD_TOO_WIDE')
  return { bid, ask, observedAt, spreadRate }
}
export async function readSymbol(symbol, { nowMs = Date.now(), fetcher = fetch, policy = POLICY } = {}) {
  const pair = policy.symbols.find(p => p.symbol === symbol)
  if (!pair) throw new Error('UNKNOWN_SYMBOL')
  const query = encodeURIComponent(pair.krakenPair)
  // Sequential read bounds burst load; both endpoints are unauthenticated and read-only.
  const rawCandles = await publicJson('/OHLC?pair=' + query + '&interval=' + policy.intervalMinutes, fetcher)
  const candles = parseCandles(rawCandles, nowMs, policy)
  const rawQuote = await publicJson('/Ticker?pair=' + query, fetcher)
  const quote = parseQuote(rawQuote, Date.now(), policy)
  return { symbol, candles, quote, source: 'Kraken public REST', receivedAt: new Date(nowMs).toISOString() }
}
