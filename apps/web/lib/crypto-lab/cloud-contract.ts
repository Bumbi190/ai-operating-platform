// Crypto Lab is PAPER-ONLY. A signed-in user may READ their own snapshot.
// Only a dedicated device bearer token may submit a summary to the admin RPC.
// Keep this validation separate from the trading engine.
import { validPrice } from './live-view'

export const CLOUD_SNAPSHOT_SCHEMA = 1 as const
export const CLOUD_STRATEGY = 'crypto-consensus-v1.0' as const

export interface CloudAgent {
  name: string
  verdict: string
}
export interface CloudSnapshot {
  schemaVersion: 1
  mode: 'PAPER_ONLY'
  strategy: typeof CLOUD_STRATEGY
  updatedAt: string
  runs: number
  startingEquityUsd: number
  cashUsd: number
  equityUsd: number
  pnlUsd: number
  halted: boolean
  haltReason: string | null
  lastError: string | null
  latestSource: string | null
  latestQuotes: Record<string, { bid: number; ask: number }>
  agents: Record<string, { signal: string; observedAt: string; breakoutWatchPrice?: number; agents: CloudAgent[] }>
  positions: Record<string, { id: string; symbol: string; qty: number; entryPrice: number; stopPrice: number; targetPrice: number; openedAt: string }>
  closedTradesTotal: number
  trades: Array<{ id: string; symbol: string; closedAt: string; pnlUsd: number; feesUsd: number; reason: string }>
  journal: Array<{ seq: number; at: string; type: string; payload: { symbol?: string; reason?: string } }>
  equitySamples: Array<{ at: string; equityUsd: number }>
  ledgerTip: { seq: number; hash: string }
  report: {
    elapsedDays: number
    coveragePct: number
    netPnlUsd: number
    returnPct: number | null
    maxObservedDrawdownPct: number
    closedTrades: number
    winRatePct: number | null
    modeledClosedFeesUsd: number
    comparable: boolean
  }
}
export interface CloudSubmission {
  sequence: number
  generatedAt: string
  payload: CloudSnapshot
}
const allowedSymbols=new Set(['BTC/USD','ETH/USD'])
const object=(value: unknown): value is Record<string,unknown> =>
  value!==null&&typeof value==='object'&&!Array.isArray(value)
const finite=(value:unknown):value is number=>
  typeof value==='number'&&Number.isFinite(value)
const integer=(value:unknown):value is number=>Number.isSafeInteger(value)
const validIso=(value:unknown):value is string=>
  typeof value==='string' && !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString()===value

export function validateCloudSubmission(
  value: unknown, nowMs=Date.now(),
): CloudSubmission {
  if(!object(value)||!object(value.payload))
    throw new Error('INVALID_PAPER_SUBMISSION')
  const p=value.payload
  if(p.schemaVersion!==1||p.mode!=='PAPER_ONLY'||
    p.strategy!==CLOUD_STRATEGY||!integer(p.runs)||
    p.runs<1||p.runs>1_000_000_000||value.sequence!==p.runs||
    !validIso(value.generatedAt)||!validIso(p.updatedAt)||
    value.generatedAt!==p.updatedAt||
    Math.abs(nowMs-Date.parse(p.updatedAt))>24*3600*1000)
    throw new Error('INVALID_PAPER_HEADER')
  if(!finite(p.equityUsd)||!finite(p.cashUsd)||
    !finite(p.startingEquityUsd)||!finite(p.pnlUsd)||
    p.cashUsd<0||p.equityUsd<0||p.startingEquityUsd<=0||
    p.startingEquityUsd>1_000_000_000||
    Math.abs((p.equityUsd-p.startingEquityUsd)-p.pnlUsd)>0.02||
    typeof p.halted!=='boolean'||!integer(p.closedTradesTotal)||
    p.closedTradesTotal<0||p.closedTradesTotal>100_000)
    throw new Error('INVALID_PAPER_ACCOUNTING')
  if(!object(p.ledgerTip)||!integer(p.ledgerTip.seq)||
    !/^[a-f0-9]{64}$/.test(String(p.ledgerTip.hash))||
    !Array.isArray(p.equitySamples)||p.equitySamples.length>720||
    !Array.isArray(p.trades)||p.trades.length>25||
    !Array.isArray(p.journal)||p.journal.length>12||
    !object(p.agents)||!object(p.latestQuotes)||!object(p.positions)||
    !object(p.report))
    throw new Error('INVALID_PAPER_SHAPE')
  if(p.trades.length>p.closedTradesTotal||p.ledgerTip.seq<p.journal.length)
    throw new Error('INVALID_PAPER_COUNTS')
  for(const [symbol,entry] of Object.entries(p.agents)){
    if(!allowedSymbols.has(symbol)||!object(entry)||!Array.isArray(entry.agents)||
      entry.agents.length>5||!validIso(entry.observedAt)||
      (entry.breakoutWatchPrice !== undefined && !validPrice(entry.breakoutWatchPrice)) ||
      !['WAIT','ENTER_LONG'].includes(String(entry.signal)))
      throw new Error('INVALID_PAPER_AGENT')
    for(const a of entry.agents){
      if(!object(a)||typeof a.name!=='string'||a.name.length>60||
        !['BUY','SELL','HOLD','PASS','BLOCK'].includes(String(a.verdict)))
        throw new Error('INVALID_PAPER_AGENT')
    }
  }
  for(const [symbol,entry] of Object.entries(p.latestQuotes)){
    if(!allowedSymbols.has(symbol)||!object(entry)||!finite(entry.bid)||
      !finite(entry.ask)||entry.bid<=0||entry.ask<entry.bid)
      throw new Error('INVALID_PAPER_QUOTE')
  }
  for(const [symbol,entry] of Object.entries(p.positions)){
    if(!allowedSymbols.has(symbol)||!object(entry)||entry.symbol!==symbol||
      !finite(entry.qty)||entry.qty<=0||!validPrice(entry.entryPrice)||
      !validPrice(entry.stopPrice)||!validPrice(entry.targetPrice)||
      entry.stopPrice>=entry.entryPrice||entry.entryPrice>=entry.targetPrice||
      !validIso(entry.openedAt))
      throw new Error('INVALID_PAPER_POSITION')
  }
  let previousSample=0
  for(const sample of p.equitySamples){
    if(!object(sample)||!validIso(sample.at)||!finite(sample.equityUsd)||
      sample.equityUsd<0||sample.equityUsd>1_000_000_000)
      throw new Error('INVALID_PAPER_SAMPLE')
    const timestamp=Date.parse(sample.at)
    if(timestamp<=previousSample||timestamp>nowMs+300_000)
      throw new Error('UNORDERED_PAPER_SAMPLE')
    previousSample=timestamp
  }
  if(!finite(p.report.elapsedDays)||!finite(p.report.coveragePct)||
    p.report.coveragePct<0||p.report.coveragePct>100.01||
    !finite(p.report.maxObservedDrawdownPct)||
    p.report.maxObservedDrawdownPct<0||p.report.maxObservedDrawdownPct>100.01||
    !integer(p.report.closedTrades)||
    p.report.closedTrades!==p.closedTradesTotal||
    typeof p.report.comparable!=='boolean')
    throw new Error('INVALID_PAPER_REPORT')
  return value as unknown as CloudSubmission
}

export function asCloudSnapshot(value:unknown):CloudSnapshot|null {
  if(!object(value)||value.schemaVersion!==1||value.mode!=='PAPER_ONLY'||
    value.strategy!==CLOUD_STRATEGY||!integer(value.runs)||
    !finite(value.equityUsd)||!finite(value.cashUsd)||
    !Array.isArray(value.journal)||!object(value.agents)||
    !object(value.positions)||!Array.isArray(value.trades))
    return null
  return value as unknown as CloudSnapshot
}
