import 'server-only'

// Read one public spot trade. The exchange may report an older trade for a
// thin market, so never substitute the local request time for the trade time.
const endpoint = 'https://api.kraken.com/0/public/PostTrade'
const maxAgeMs = 15 * 60_000
const freshMs = 60_000

export async function readCryptoQuote(asset: string, currency: string, signal: AbortSignal) {
  if (
    signal.aborted ||
    typeof asset !== 'string' ||
    typeof currency !== 'string' ||
    !/^(BTC|ETH|SOL|XRP)$/i.test(asset) ||
    !/^(USD|EUR|USDT)$/i.test(currency)
  )
    return null

  const base = asset.toUpperCase()
  const quote = currency.toUpperCase()
  const symbol = base + '/' + quote
  const url = new URL(endpoint)
  url.searchParams.set('symbol', symbol)
  url.searchParams.set('count', '1')
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(4_000)])
  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: deadline,
    })
    if (!response.ok || deadline.aborted || Number(response.headers.get('content-length')) > 8192) return null
    const text = await response.text()
    if (deadline.aborted || text.length > 8192) return null
    const data = JSON.parse(text)
    const result = data?.result
    if (
      !Array.isArray(data?.error) ||
      data.error.length ||
      result?.count !== 1 ||
      !Array.isArray(result.trades) ||
      result.trades.length !== 1
    )
      return null
    const trade = result.trades[0]
    if (
      trade?.symbol !== symbol ||
      trade.quote_asset !== quote ||
      trade.base_asset !== (base === 'BTC' ? 'XBT' : base) ||
      typeof trade.price !== 'string' ||
      !/^\d{1,10}(?:\.\d{1,12})?$/.test(trade.price) ||
      typeof trade.trade_ts !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(trade.trade_ts) ||
      result.last_ts !== trade.trade_ts
    )
      return null
    const price = Number(trade.price)
    const time = Date.parse(trade.trade_ts)
    if (!Number.isFinite(time) || price <= 0) return null
    const timestamp = new Date(time).toISOString()
    const age = Date.now() - time
    if (timestamp.slice(0, 19) !== trade.trade_ts.slice(0, 19) || age < -5_000 || age > maxAgeMs) return null
    return {
      source: 'Kraken Spot',
      symbol,
      currency: quote,
      price,
      timestamp,
      stale: age > freshMs,
    }
  } catch {
    // Never pass exchange error text or network details into the model.
    return null
  }
}
