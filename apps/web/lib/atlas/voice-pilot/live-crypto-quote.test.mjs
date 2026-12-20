import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileFunction } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const { outputText } = ts.transpileModule(
  readFileSync(new URL('./live-crypto-quote.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
)
const run = compileFunction(outputText, ['exports', 'require', 'fetch', 'Date'])
const now = Date.parse('2026-12-20T11:00:00Z')
const timestamp = '2026-12-20T10:59:59.117998321Z'
function payload(fields = {}) {
  const trade = {
    symbol: 'BTC/USD',
    base_asset: 'XBT',
    quote_asset: 'USD',
    price: '45360.30000',
    trade_ts: timestamp,
    trade_id: 'sensitive',
    description: 'never relay exchange text',
    ...fields,
  }
  return { error: [], result: { count: 1, last_ts: trade.trade_ts, trades: [trade] } }
}
function example(data = payload(), reply = async () => Response.json(data)) {
  const calls = []
  const api = {}
  const controller = new AbortController()
  run(
    api,
    (key) => {
      assert.equal(key, 'server-only')
      return {}
    },
    async (url, options) => {
      calls.push({ url, options })
      return reply(controller, options.signal)
    },
    class extends Date {
      static now() {
        return now
      }
    },
  )
  return {
    calls,
    controller,
    read: (asset = 'BTC', currency = 'USD') => api.readCryptoQuote(asset, currency, controller.signal),
  }
}

test('reads only a public Kraken spot trade and projects the trade time in UTC', async () => {
  const { calls, read } = example()
  const data = await read('btc', 'usd')
  assert.deepEqual(data, {
    source: 'Kraken Spot',
    symbol: 'BTC/USD',
    price: 45360.3,
    currency: 'USD',
    timestamp: '2026-12-20T10:59:59.117Z',
    stale: false,
  })
  assert.equal(calls.length, 1)
  const { url, options } = calls[0]
  assert.equal(url.href, 'https://api.kraken.com/0/public/PostTrade?symbol=BTC%2FUSD&count=1')
  assert.equal(options.method, 'GET')
  assert.deepEqual(options.headers, { Accept: 'application/json' })
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.cache, 'no-store')
  assert.ok(options.signal instanceof AbortSignal)
})

test('supports the approved spot pairs without converting USDT to USD', async () => {
  for (const a of ['BTC', 'ETH', 'SOL', 'XRP'])
    for (const q of ['USD', 'EUR', 'USDT']) {
      const symbol = a + '/' + q
      const { read } = example(payload({ symbol, base_asset: a === 'BTC' ? 'XBT' : a, quote_asset: q }))
      const quote = await read(a, q)
      assert.equal(quote.currency, q)
      assert.equal(quote.symbol, symbol)
    }
})

test('unapproved symbols, URLs and aborted operations never open a request', async () => {
  const { read, calls, controller } = example()
  for (const a of [null, {}, 'BTC/USD', 'ETH&count=2', 'XBT', '__proto__', 'https://invalid', 'BTC\n'])
    assert.equal(await read(a), null)
  for (const q of [null, {}, 'SEK', 'USD/USDT', 'USD\n', 'EUR?order=1'])
    assert.equal(await read('BTC', q), null)
  controller.abort()
  assert.equal(await read(), null)
  assert.equal(calls.length, 0)
})

test('trade age is derived from the exchange, with no price returned for expired or suspect data', async () => {
  const age = (s) => example(payload({ trade_ts: new Date(now - s * 1000).toISOString() })).read()
  assert.equal((await age(60)).stale, false)
  assert.equal((await age(61)).stale, true)
  assert.equal((await age(900)).stale, true)
  assert.equal(await age(901), null)
  assert.equal(await age(-6), null)
  for (const trade_ts of ['invalid', '2026-12-20T10:59:59', '2026-12-20T11:00:00Z inject']) {
    assert.equal(await example(payload({ trade_ts })).read(), null)
  }
})

test('mismatched data, failed requests and aborted replies cannot return an answer', async () => {
  for (const bad of [
    { symbol: 'SOL/USD' },
    { quote_asset: 'USDT' },
    { base_asset: 'ETH' },
    { price: '0.0' },
    { price: '-2' },
    { price: 'NaN' },
    { price: 123 },
    { price: '1e8' },
  ])
    assert.equal(await example(payload(bad)).read(), null)
  for (const data of [
    null,
    { error: ['private'], result: payload().result },
    { error: [] },
    { error: [], result: { ...payload().result, count: 2 } },
    { error: [], result: { ...payload().result, last_ts: 'x' } },
  ])
    assert.equal(await example(data).read(), null)
  for (const reply of [
    () => {
      throw Error('private')
    },
    () => new Response('not json'),
    () => Response.json(payload(), { status: 429 }),
    () => Response.json(payload({ message: 'x'.repeat(9000) })),
    (c, s) => {
      c.abort()
      assert.equal(s.aborted, true)
      return Response.json(payload())
    },
  ])
    assert.equal(await example(null, reply).read(), null)
})
