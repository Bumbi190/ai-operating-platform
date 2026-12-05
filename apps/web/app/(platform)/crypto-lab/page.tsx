/**
 * Crypto Lab — local proof of concept in Omnira, isolated from Axel/futures.
 * Read-only dashboard for the local paper runner's immutable-checked snapshot.
 * Never accepts trades, broker credentials, order commands or user deposits.
 * The local disk path is NOT a cloud persistence solution.
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { OSPage } from '@/components/platform/os/OSPage'
import { readOwnerPaperSnapshot } from '@/lib/crypto-lab/owner-snapshot'

export const metadata: Metadata = { title: 'Crypto Lab · Paper Trading · Omnira' }
export const dynamic = 'force-dynamic'
type Opinion = { name: string; verdict: string; strength?: number; evidence?: Record<string, number> }
type AgentReport = { signal: string; observedAt: string; agents: Opinion[] }
type PaperPosition = { id: string; symbol: string; qty: number; entryPrice: number; stopPrice: number; targetPrice: number; openedAt: string }
type PaperTrade = { id: string; symbol: string; pnlUsd: number; reason: string; closedAt: string; feesUsd: number }
type PaperEvent = { seq: number; type: string; at: string; payload: { symbol?: string; reason?: string }; previousHash?: string; hash?: string }
type PaperState = {
  mode: 'PAPER_ONLY'; strategy: string; updatedAt: string; cashUsd: number; startingEquityUsd: number
  halted: boolean; haltReason: string | null; runs: number; lastError: string | null
  positions: Record<string, PaperPosition>; trades: PaperTrade[]; journal: PaperEvent[]
  latestQuotes: Record<string, { bid: number; ask: number }>; agents: Record<string, AgentReport>
  closedTradesTotal?: number
  equitySamples?: Array<{at:string;equityUsd:number}>
  report?: {elapsedDays:number;coveragePct:number;returnPct:number|null;maxObservedDrawdownPct:number;modeledClosedFeesUsd:number;comparable:boolean}
}
const usd = (n: number) => new Intl.NumberFormat('sv-SE', { style:'currency',currency:'USD',maximumFractionDigits:2 }).format(n)
const number = (n: number) => new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 8 }).format(n)
const localTime = (value: string) => new Date(value).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'})

function PaperEquityChart({samples}:{samples:Array<{at:string;equityUsd:number}>}){
  if(samples.length<2)return <p className="text-sm text-slate-400">Vi väntar på fler observerade timvärden.</p>
  const points=samples.slice(-720).filter(s=>Number.isFinite(s.equityUsd))
  if(points.length<2)return <p className="text-sm text-slate-400">För få godkända mätpunkter.</p>
  const low=Math.min(...points.map(s=>s.equityUsd))
  const high=Math.max(...points.map(s=>s.equityUsd))
  const spread=Math.max(high-low,1)
  const width=800,height=180
  const path=points.map((s,i)=>{
    const x=(i/Math.max(1,points.length-1))*width
    const y=height-12-((s.equityUsd-low)/spread)*(height-24)
    return (i===0?'M':'L')+x.toFixed(2)+','+y.toFixed(2)
  }).join(' ')
  return <div className="rounded-2xl bg-slate-900/70 border border-white/10 p-4">
    <div className="flex flex-wrap justify-between gap-2 pb-3 text-xs text-slate-400">
      <span>{localTime(points[0].at)}</span>
      <span>{points.length} uppmätta timvärden · Senast {localTime(points.at(-1)!.at)}</span>
    </div>
    <svg viewBox={`${0} ${0} ${width} ${height}`} role="img"
      aria-label="Observerat virtuellt portföljvärde över tid" className="w-full h-auto">
      <path d={path} fill="none" stroke="#22d3ee" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <div className="flex justify-between gap-2 pt-2 text-xs text-slate-400">
      <span>Min {usd(low)}</span><span>Max {usd(high)}</span>
    </div>
  </div>
}

async function snapshot(): Promise<PaperState | null> {
  // The pilot has zero credentials and intentionally refuses cloud filesystem reads.
  if (process.env.VERCEL || process.env.OMNIRA_CRYPTO_READ_CLOUD==='true') {
    return await readOwnerPaperSnapshot()
  }
  const dir=process.env.OMNIRA_CRYPTO_LAB_DIR ||
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),'.local','share'),'Omnira','CryptoLab')
  try{
    const input=JSON.parse(await readFile(path.join(dir,'paper-state-v1.json'),'utf8')) as PaperState
    if (input?.mode!=='PAPER_ONLY' || !Array.isArray(input?.journal)) return null
    let previousHash='GENESIS'
    for (let i=0;i<input.journal.length;i++) {
      const event=input.journal[i]
      const {hash,...body}=event
      if (event.seq!==i+1 || event.previousHash!==previousHash ||
        createHash('sha256').update(JSON.stringify(body)).digest('hex')!==hash) return null
      previousHash=hash
    }
    return input
  }catch{return null}
}
export default async function CryptoLabPage() {
  const state=await snapshot()
  const equity=state ? state.cashUsd+Object.values(state.positions).reduce(
    (sum,p)=>sum+p.qty*(state.latestQuotes[p.symbol]?.bid ?? 0),0) : 0
  const pnl=state?equity-state.startingEquityUsd:0
  const recent=state?.journal.slice(-8).reverse() || []
  const freshnessMs=state?Date.now()-new Date(state.updatedAt).getTime():Infinity
  const stale=state && (!Number.isFinite(freshnessMs)||freshnessMs>150*60*1000)
  return <OSPage density="comfortable">
    <div className="flex flex-wrap justify-between gap-4 items-start">
      <div>
        <p className="text-xs font-semibold tracking-[0.25em] uppercase text-cyan-400">Omnira / Trading Research</p>
        <h1 className="text-3xl font-semibold mt-2 text-white">Crypto Lab</h1>
        <p className="text-sm text-slate-400 mt-2 max-w-2xl">BTC och ETH · läsbart paper trading-system med separata analysagenter. Ingen riktig handel, ingen börsnyckel och inga insättningar.</p>
      </div>
      <div className="flex items-center gap-3">
        <Link href="/trading" className="text-sm text-sky-300 hover:underline">Axels tradingmiljö</Link>
        <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-200">PAPER ONLY</span>
      </div>
    </div>
    {!state ? <div className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-6">
      <h2 className="font-semibold text-lg text-amber-200">Ingen verifierad demostatistik tillgänglig</h2>
      <p className="text-sm text-slate-300 mt-2">Crypto Lab väntar på en bekräftad privat synkronisering eller lokal demojournal. Ingen riktig handel är ansluten. Det visas aldrig påhittade resultat.</p>
      <code className="text-xs text-slate-300 block mt-4 break-all">node scripts/crypto-lab/cli.mjs tick</code>
    </div> : <>
      <div className="flex flex-wrap gap-3 text-xs">
        <span className={"rounded-full border px-3 py-2 "+(state.halted?'border-red-500/40 text-red-300':'border-emerald-500/40 text-emerald-300')}>
          {state.halted?'NYA POSITIONER SPÄRRADE':'RISKMOTOR AKTIV'}
        </span>
        <span className={"rounded-full border px-3 py-2 "+(stale?'border-amber-500/40 text-amber-300':'border-slate-600 text-slate-300')}>
          {stale?'INGA FÄRSKA KÖRNINGAR':'SENASTE KÖRNING: '+localTime(state.updatedAt)}
        </span>
        <span className="rounded-full border border-slate-600 px-3 py-2 text-slate-300">{state.runs} genomförda cykler</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Totalt virtuellt värde',usd(equity)],
          ['Resultat sedan start',usd(pnl)],
          ['Virtuella likvida medel',usd(state.cashUsd)],
          ['Avslutade demotrades',String(state.closedTradesTotal ?? state.trades.length)],
        ].map(([label,value])=><div key={label} className="rounded-2xl border border-white/10 bg-slate-900/70 p-5">
          <p className="text-xs text-slate-400">{label}</p><p className="text-xl md:text-2xl text-white font-semibold mt-2">{value}</p>
        </div>)}
      </div>
      {state.report && <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Timtäckning',state.report.coveragePct.toFixed(2)+' %'],
          ['Maximal observerad nedgång',state.report.maxObservedDrawdownPct.toFixed(2)+' %'],
          ['Simulerade avslutsavgifter',usd(state.report.modeledClosedFeesUsd)],
          ['Utvärderingsperiod',state.report.elapsedDays.toFixed(1)+' dagar'],
        ].map(([label,value])=><div key={label} className="rounded-xl border border-white/10 p-4">
          <p className="text-xs text-slate-400">{label}</p>
          <p className="text-base text-white font-semibold mt-1">{value}</p>
        </div>)}
      </div>}
      {!!state.equitySamples?.length && <section className="space-y-3">
        <h2 className="text-xl font-semibold text-white">Demokontots historik</h2>
        <PaperEquityChart samples={state.equitySamples}/>
        <p className="text-xs text-slate-500">Historiken visar uppmätt simulerat portföljvärde, inte en avkastningsprognos.</p>
      </section>}
      {state.haltReason && <div className="rounded-xl bg-red-950/30 border border-red-500/30 p-4 text-sm text-red-200">Kill switch: {state.haltReason}</div>}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-white">Analysagenter</h2>
        <div className="grid md:grid-cols-2 gap-4">
          {Object.entries(state.agents).map(([symbol,result])=><div key={symbol} className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 space-y-3">
            <div className="flex justify-between items-center gap-2"><h3 className="text-lg font-semibold text-white">{symbol}</h3>
              <span className="text-xs rounded-full border border-white/20 px-3 py-1 text-slate-300">{result.signal}</span></div>
            <div className="grid gap-2">{result.agents.map(a=><div key={a.name} className="flex items-center justify-between text-sm gap-3 border-b border-white/5 pb-2">
              <span className="text-slate-300">{a.name}</span><span className={a.verdict==='BUY'?'text-emerald-300':a.verdict==='SELL' || a.verdict==='BLOCK'?'text-rose-300':'text-sky-300'}>{a.verdict}</span></div>)}</div>
            <p className="text-xs text-slate-500">Analys: {localTime(result.observedAt)}</p>
          </div>)}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-white">Öppna demopositioner</h2>
        {Object.keys(state.positions).length===0?<p className="text-sm text-slate-400">Inga positioner. Systemet öppnar bara när reglerna ger klartecken.</p>:
          <div className="grid md:grid-cols-2 gap-4">{Object.values(state.positions).map(p=><div key={p.id} className="rounded-xl border border-white/10 p-5 space-y-2 text-sm">
            <p className="font-semibold text-lg text-white">{p.symbol}</p>
            <p className="text-slate-300">Antal: {number(p.qty)}</p>
            <p className="text-slate-300">Ingång: {usd(p.entryPrice)}</p>
            <p className="text-rose-300">Stop-loss: {usd(p.stopPrice)}</p>
            <p className="text-emerald-300">Mål: {usd(p.targetPrice)}</p>
          </div>)}</div>}
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-white">Spårbar journal</h2>
        <div className="rounded-2xl border border-white/10 overflow-hidden">
          {recent.map(event=><div key={event.seq} className="flex flex-wrap justify-between gap-3 p-4 border-b border-white/10 text-sm">
            <span className="text-slate-200">{event.type} <span className="text-slate-400">{event.payload.symbol || event.payload.reason || ''}</span></span>
            <span className="text-slate-400">{localTime(event.at)}</span>
          </div>)}
        </div>
      </section>
    </>}
    <p className="text-xs text-slate-500">Forskningspilot. Enkla regelbaserade agenter; inga garantier om resultat. Resultat inkluderar simulerade avgifter och slippage, inte verklig orderexekvering.</p>
  </OSPage>
}
