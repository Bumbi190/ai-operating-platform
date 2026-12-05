'use client'

import { useEffect, useRef, useState } from 'react'
import type { AutoscaleInfo, IChartApi, IPriceLine, ISeriesApi, UTCTimestamp } from 'lightweight-charts'
import {
  CRYPTO_PAIRS, LIVE_POLL_MS, MARKET_INTERVAL_MINUTES, isTradeSnapshotFresh,
  type CryptoPair, type LiveResponse, type MarketCandle, type TradeLevel,
} from '@/lib/crypto-lab/live-view'

const usd = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', dateStyle: 'short', timeStyle: 'short' })
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' })
const colors: Record<TradeLevel['label'], string> = {
  Ingång: '#38bdf8', 'Stop-loss': '#fb7185', Mål: '#34d399', Utbrottsnivå: '#fbbf24',
}

type Chart = { api: IChartApi; series: ISeriesApi<'Candlestick'>; lines: IPriceLine[]; fit: boolean }

function PriceChart({ pair, candles, levels, stale }: {
  pair: CryptoPair; candles: MarketCandle[]; levels: TradeLevel[]; stale: boolean
}) {
  const node = useRef<HTMLDivElement>(null)
  const handle = useRef<Chart | null>(null)
  const overlay = useRef<TradeLevel[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    const container = node.current
    if (!container) return
    let disposed = false
    let chart: IChartApi | null = null
    void import('lightweight-charts').then(lib => {
      if (disposed) return
      chart = lib.createChart(container, {
        autoSize: true,
        layout: {
          background: { type: lib.ColorType.Solid, color: 'transparent' },
          textColor: '#94a3b8', attributionLogo: false,
        },
        grid: { horzLines: { color: '#1e293b' }, vertLines: { color: '#1e293b' } },
        timeScale: {
          timeVisible: true, secondsVisible: false, rightOffset: 4,
          tickMarkFormatter: (value: unknown) => clock.format(Number(value) * 1000),
        },
        localization: {
          timeFormatter: (value: unknown) => time.format(Number(value) * 1000),
          priceFormatter: (value: number) => usd.format(value),
        },
      })
      const series = chart.addSeries(lib.CandlestickSeries, {
        upColor: '#34d399', downColor: '#f87171', borderVisible: false,
        wickUpColor: '#34d399', wickDownColor: '#f87171',
        priceLineVisible: true, priceLineColor: '#94a3b8',
        autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => {
          const info = base()
          if (!info?.priceRange || !overlay.current.length) return info
          return { ...info, priceRange: {
            minValue: Math.min(info.priceRange.minValue, ...overlay.current.map(level => level.price)),
            maxValue: Math.max(info.priceRange.maxValue, ...overlay.current.map(level => level.price)),
          } }
        },
      })
      handle.current = { api: chart, series, lines: [], fit: false }
      setStatus('ready')
    }).catch(() => {
      if (!disposed) setStatus('failed')
    })
    return () => { disposed = true; handle.current = null; chart?.remove() }
  }, [])

  useEffect(() => {
    const chart = handle.current
    if (!chart || status !== 'ready') return
    chart.series.setData(candles.map(candle => ({ ...candle, time: candle.time as UTCTimestamp })))
    if (!chart.fit && candles.length) {
      chart.api.timeScale().setVisibleLogicalRange({ from: Math.max(0, candles.length - 72), to: candles.length + 3 })
      chart.fit = true
    }
  }, [candles, status])

  const levelKey = JSON.stringify(levels)
  useEffect(() => {
    const chart = handle.current
    if (!chart || status !== 'ready') return
    const visibleLevels = JSON.parse(levelKey) as TradeLevel[]
    overlay.current = visibleLevels
    chart.lines.forEach(line => chart.series.removePriceLine(line))
    chart.lines = visibleLevels.map(level => chart.series.createPriceLine({
      price: level.price, title: level.label, color: colors[level.label],
      lineWidth: 1, lineStyle: level.label === 'Utbrottsnivå' || stale ? 2 : 0,
      axisLabelVisible: true,
    }))
  }, [levelKey, stale, status])

  return <>
    <div ref={node} role="img" aria-label={`${pair} prisgraf med femminutersljus och demotradenivåer`}
      className={`h-64 w-full min-w-0 md:h-80 ${status === 'failed' ? 'hidden' : ''}`} />
    {status === 'failed' && <p className="p-4 text-sm text-slate-400">Diagrammet kunde inte ritas. Pris och nivåer visas här ändå.</p>}
  </>
}

function PairGraph({ pair }: { pair: CryptoPair }) {
  const [data, setData] = useState<LiveResponse>({ market: null, trades: null })
  const [updated, setUpdated] = useState<number | null>(null)
  const [error, setError] = useState<'price' | 'session' | 'connection' | null>(null)
  const [clockNow, setClockNow] = useState(0)

  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | null = null
    async function update() {
      if (document.hidden || controller || disposed) return
      clearTimeout(timer)
      const request = new AbortController()
      controller = request
      const abort = setTimeout(() => request.abort(), 12_000)
      try {
        const response = await fetch('/api/crypto-lab/live?pair=' + encodeURIComponent(pair), {
          cache: 'no-store', signal: request.signal,
        })
        if (disposed) return
        if (response.status === 401 || response.status === 403) {
          setData({ market: null, trades: null }); setUpdated(null); setError('session')
          return
        }
        if (!response.ok) throw new Error('market')
        const next: LiveResponse = await response.json()
        if (disposed) return
        setData(previous => ({ market: next.market ?? previous.market, trades: next.trades }))
        if (next.market) setUpdated(Date.now())
        setError(next.market ? null : 'price')
      } catch {
        if (!disposed) setError('connection')
      } finally {
        clearTimeout(abort)
        controller = null
        if (!disposed) {
          setClockNow(Date.now())
          timer = setTimeout(update, LIVE_POLL_MS)
        }
      }
    }
    function visibility() {
      if (document.hidden) clearTimeout(timer)
      else void update()
    }
    void update()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      disposed = true
      clearTimeout(timer)
      controller?.abort()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [pair])

  const last = data.market?.candles.at(-1)
  const trades = data.trades
  const fresh = !!trades && isTradeSnapshotFresh(trades.asOf, clockNow)
  const freshPlan = fresh && trades?.plan && isTradeSnapshotFresh(trades.plan.observedAt, clockNow) ? trades.plan : null
  const levels = trades?.active?.levels ?? (freshPlan ? [freshPlan.level] : [])
  return <>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-3">
      <p className="text-xl font-semibold text-slate-100" aria-live="off">{last ? usd.format(last.close) : '–'}</p>
      <p className="text-xs text-slate-400" role="status">
        {error === 'session' ? 'Logga in igen för att se grafen.' : error ?
          last ? 'Kunde inte uppdatera kursen. Visar senast hämtade värde.' : 'Kursflödet är inte tillgängligt just nu.' :
          updated ? `Kurs hämtad kl. ${clock.format(updated)} · Stockholm` : 'Hämtar kurs från Kraken …'}
      </p>
    </div>
    {data.market && <PriceChart pair={pair} candles={data.market.candles} levels={levels} stale={!fresh} />}
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
        <h3 className="text-sm font-semibold text-amber-300">Planerade demotrades</h3>
        <p className="mt-1 text-sm text-slate-300">{freshPlan ? <>
          Möjlig långposition. Senast analyserade utbrottsnivå <strong>{usd.format(freshPlan.level.price)}</strong>. Nivån kan flyttas och reglerna prövas på nästa stängda timstapel.
        </> : !fresh || !trades?.analysisAvailable ? 'Ingen aktuell bevakningsplan bekräftad.' : 'Ingen bevakningsplan enligt senaste analys.'}</p>
        <p className="mt-1 text-xs text-slate-400">Bevakning, inte en väntande order.</p>
      </div>
      <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3">
        <h3 className="text-sm font-semibold text-sky-300">Aktiva demotrades</h3>
        {trades?.active ? <>
          <p className="mt-1 text-xs text-slate-400">{fresh ? 'Öppen sedan' : 'Senast bekräftad som öppen. Öppnades'} {time.format(new Date(trades.active.openedAt))}</p>
          <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {trades.active.levels.map(level => <div key={level.label}>
              <dt style={{ color: colors[level.label] }}>{level.label}</dt><dd className="text-slate-100">{usd.format(level.price)}</dd>
            </div>)}
          </dl>
        </> : <p className="mt-1 text-sm text-slate-300">{trades?.positionLevelsUnavailable ? 'Den senast sparade positionens nivåer är inte verifierade.' : fresh ? 'Ingen öppen demoposition.' : 'Ingen aktuell status för öppna positioner.'}</p>}
      </div>
    </div>
    <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 pb-4 text-xs text-slate-400">
      <p>Kraken · {MARKET_INTERVAL_MINUTES} min per ljus · uppdateras ungefär var 30:e sekund när fliken visas</p>
      <p>{trades ? `Demodata ${time.format(new Date(trades.asOf))}${fresh ? '' : ' · inaktuell'}` : 'Ingen bekräftad demodata'} · <a className="underline" href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™</a> © 2026 TradingView, Inc.</p>
    </div>
  </>
}

export function CryptoLiveGraph() {
  const [pair, setPair] = useState<CryptoPair>('BTC/USD')
  return <section aria-labelledby="crypto-live-title" className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="crypto-live-title" className="text-xl font-semibold text-white">Livegraf</h2>
        <p className="text-sm text-slate-400">Marknadskurs och simulerade tradenivåer. Demomotorn kör per timme.</p>
      </div>
      <div role="group" aria-label="Valutapar" className="flex gap-2">
        {CRYPTO_PAIRS.map(value => <button key={value} type="button" aria-pressed={pair === value}
          onClick={() => setPair(value)} className={`rounded-lg border px-3 py-2 text-xs font-semibold ${pair === value
            ? 'border-sky-400/60 bg-sky-500/15 text-sky-200' : 'border-white/10 text-slate-400 hover:text-white'}`}>{value}</button>)}
      </div>
    </div>
    <div className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-slate-900/70">
      <PairGraph key={pair} pair={pair} />
    </div>
  </section>
}
