// Read-only bounded export of the local PAPER ledger.
// Does not write paper trades and does not contain any broker/exchange order APIs.
import {verifyState, equityUsd} from '../engine.mjs'
import {report} from '../report.mjs'

const MAX_BYTES=90_000
const cleanNumber=(value)=>{
  if(typeof value!=='number'||!Number.isFinite(value))throw new Error('SNAPSHOT_NONFINITE_NUMBER')
  return Math.round(value*1e8)/1e8
}
const iso=(value)=>{
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))
    throw new Error('SNAPSHOT_INVALID_TIMESTAMP')
  return new Date(value).toISOString()
}
const cleanPosition=(position)=>({
  id:String(position.id),symbol:String(position.symbol),
  openedAt:iso(position.openedAt),
  qty:cleanNumber(position.qty),entryPrice:cleanNumber(position.entryPrice),
  stopPrice:cleanNumber(position.stopPrice),
  targetPrice:cleanNumber(position.targetPrice),
})
export function serializePaperSnapshot(input){
  const state=verifyState(input)
  if(state.mode!=='PAPER_ONLY'||state.strategy!=='crypto-consensus-v1.0'||
    !Number.isSafeInteger(state.runs)||state.runs<1)throw new Error('PAPER_ONLY_STRATEGY_REQUIRED')
  const equity=equityUsd(state)
  const analysis=report(state)
  const agents={}
  for(const [symbol,entry] of Object.entries(state.agents)){
    if(!['BTC/USD','ETH/USD'].includes(symbol))throw new Error('UNKNOWN_PAPER_SYMBOL')
    const priorHigh=entry.agents.find((a)=>a.name==='Breakout Agent')?.evidence?.priorHigh
    agents[symbol]={
      signal:String(entry.signal),
      observedAt:iso(entry.observedAt),
      ...(Number.isFinite(priorHigh)&&priorHigh>0&&priorHigh<1_000_000_000
        ? {breakoutWatchPrice:cleanNumber(priorHigh)} : {}),
      agents:entry.agents.map((a)=>({name:String(a.name),verdict:String(a.verdict)})),
    }
  }
  const positions={}
  for(const [symbol,pos] of Object.entries(state.positions)){
    if(!['BTC/USD','ETH/USD'].includes(symbol))throw new Error('UNKNOWN_PAPER_SYMBOL')
    positions[symbol]=cleanPosition(pos)
  }
  const quotes={}
  for(const [symbol,q] of Object.entries(state.latestQuotes)){
    if(!['BTC/USD','ETH/USD'].includes(symbol))throw new Error('UNKNOWN_PAPER_SYMBOL')
    quotes[symbol]={bid:cleanNumber(q.bid),ask:cleanNumber(q.ask)}
  }
  const lastJournal=state.journal.at(-1)
  if(!lastJournal||typeof lastJournal.hash!=='string')throw new Error('JOURNAL_TIP_REQUIRED')
  const payload={
    schemaVersion:1,mode:'PAPER_ONLY',strategy:state.strategy,
    updatedAt:iso(state.updatedAt),runs:state.runs,
    startingEquityUsd:cleanNumber(state.startingEquityUsd),
    cashUsd:cleanNumber(state.cashUsd),
    equityUsd:cleanNumber(equity),
    pnlUsd:cleanNumber(equity-state.startingEquityUsd),
    halted:state.halted===true,haltReason:state.haltReason||null,
    lastError:state.lastError||null,
    latestQuotes:quotes,
    latestSource:state.latestSource,
    agents,positions,
    closedTradesTotal:state.trades.length,
    trades:state.trades.slice(-25).map((t)=>({
      id:String(t.id),symbol:String(t.symbol),
      closedAt:iso(t.closedAt),pnlUsd:cleanNumber(t.pnlUsd),
      feesUsd:cleanNumber(t.feesUsd),reason:String(t.reason),
    })),
    journal:state.journal.slice(-12).map((e)=>({
      seq:e.seq,at:iso(e.at),type:String(e.type),
      payload:{
        symbol:typeof e.payload?.symbol==='string'?e.payload.symbol:undefined,
        reason:typeof e.payload?.reason==='string'?e.payload.reason:undefined,
      },
    })),
    ledgerTip:{seq:lastJournal.seq,hash:lastJournal.hash},
    // Bounded 30-day visual history; full original journal remains only on Windows.
    equitySamples:(state.equitySamples||[]).slice(-720)
      .map((s)=>({at:iso(s.at),equityUsd:cleanNumber(s.equityUsd)})),
    report:{
      elapsedDays:analysis.elapsedDays,coveragePct:analysis.coveragePct,
      netPnlUsd:analysis.netPnlUsd,returnPct:analysis.returnPct,
      maxObservedDrawdownPct:analysis.maxObservedDrawdownPct,
      closedTrades:analysis.closedTrades,
      winRatePct:analysis.winRatePct,
      modeledClosedFeesUsd:analysis.modeledClosedFeesUsd,
      comparable:analysis.comparable,
    },
  }
  const size=Buffer.byteLength(JSON.stringify(payload),'utf8')
  if(size>MAX_BYTES)throw new Error('SNAPSHOT_TOO_LARGE')
  return Object.freeze(payload)
}
