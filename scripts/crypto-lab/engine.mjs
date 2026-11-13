// OMNIRA CRYPTO LAB / ISOLATED PAPER ENGINE
// No imports from Omnira's canonical futures/Axel stack; no broker order API.
import { createHash } from 'node:crypto'
import { POLICY } from './config.mjs'
import { analyze } from './agents.mjs'

export function createState(nowMs = Date.now(), policy = POLICY) {
  const now = new Date(nowMs).toISOString()
  return {
    schemaVersion: 1, mode: 'PAPER_ONLY', strategy: 'crypto-consensus-v1.0',
    createdAt: now, updatedAt: now, cashUsd: policy.initialCash,
    startingEquityUsd: policy.initialCash, peakEquityUsd: policy.initialCash,
    dayKey: now.slice(0,10), dayStartEquityUsd: policy.initialCash,
    positions: {}, trades: [], journal: [], equitySamples: [], lastCandleStart: {},
    agents: {}, runs: 0, halted: false, haltReason: null, lastError: null,
    latestQuotes: {}, latestSource: null,
  }
}
export function addEvent(state,type,payload={},nowMs=Date.now()) {
  const previousHash = state.journal.at(-1)?.hash || 'GENESIS'
  const event = { seq: state.journal.length+1, at:new Date(nowMs).toISOString(), type, payload, previousHash }
  event.hash=createHash('sha256').update(JSON.stringify(event)).digest('hex')
  state.journal.push(event)
  return event
}
export function verifyState(state) {
  if (!state || state.mode!=='PAPER_ONLY' || state.schemaVersion!==1 ||
    !Number.isFinite(state.cashUsd) || state.cashUsd < -0.01 ||
    !Array.isArray(state.journal) || !Array.isArray(state.trades) ||
    typeof state.positions!=='object' || state.positions===null) throw new Error('LEDGER_INVALID')
  let previousHash='GENESIS'
  for (let i=0;i<state.journal.length;i++) {
    const ev=state.journal[i]
    const {hash,...body}=ev
    const expected=createHash('sha256').update(JSON.stringify(body)).digest('hex')
    if (ev.seq!==i+1 || ev.previousHash!==previousHash || ev.hash!==expected)
      throw new Error('LEDGER_HASH_MISMATCH')
    previousHash=hash
  }
  return state
}
export function equityUsd(state, quotes=state.latestQuotes) {
  let equity=state.cashUsd
  for (const position of Object.values(state.positions)) {
    const price = quotes[position.symbol]?.bid
    if (!Number.isFinite(price) || price<=0) throw new Error('MARK_TO_MARKET_MISSING')
    equity += position.qty*price
  }
  return equity
}
export function guard(state, equity, policy=POLICY) {
  if (state.halted) return state.haltReason || 'HALTED'
  if ((state.peakEquityUsd-equity)/state.peakEquityUsd>=policy.maxTotalDrawdown)
    return 'MAX_DRAWDOWN'
  if ((state.dayStartEquityUsd-equity)/state.dayStartEquityUsd>=policy.dailyLossLimit)
    return 'DAILY_LOSS_LIMIT'
  return null
}
function exitPosition(state, position, quote, reason, nowMs, policy) {
  // Live observed bid used as the paper exit mark. Slippage and exit fees included.
  const price=(reason==='STOP_LOSS' ? Math.min(quote.bid,position.stopPrice) : quote.bid)*(1-policy.slippageRate)
  const proceeds=position.qty*price
  const exitFee=proceeds*policy.feeRate
  const pnl=proceeds-exitFee-position.entryCostUsd-position.entryFeeUsd
  state.cashUsd += proceeds-exitFee
  delete state.positions[position.symbol]
  const trade={id:position.id,symbol:position.symbol,openedAt:position.openedAt,
    closedAt:new Date(nowMs).toISOString(),entryPrice:position.entryPrice,exitPrice:price,
    qty:position.qty,feesUsd:position.entryFeeUsd+exitFee,pnlUsd:pnl,
    returnPct:100*pnl/(position.entryCostUsd+position.entryFeeUsd),reason}
  state.trades.push(trade)
  addEvent(state,'PAPER_EXIT',trade,nowMs)
}
function openPosition(state, observation, analysis, equity, nowMs, policy) {
  const {symbol,quote}=observation
  if (Object.keys(state.positions).length>=policy.maxOpenPositions) return 'MAX_POSITIONS'
  if (state.positions[symbol]) return 'ALREADY_OPEN'
  const entryPrice=quote.ask*(1+policy.slippageRate)
  const stopFraction=Math.max(policy.minStopFraction,Math.min(policy.maxStopFraction,2*analysis.atr/entryPrice))
  const stopPrice=entryPrice*(1-stopFraction)
  const targetPrice=entryPrice+(entryPrice-stopPrice)*policy.rewardMultiple
  // Include both fees and adverse assumed exit slippage in risk per unit.
  const downsidePerUnit=entryPrice-stopPrice+entryPrice*policy.feeRate+
    stopPrice*(policy.feeRate+policy.slippageRate)
  const maxByRisk=(equity*policy.riskPerTrade)/downsidePerUnit
  const maxByCapital=(equity*policy.maxCapitalPerTrade)/(entryPrice*(1+policy.feeRate))
  const maxByCash=state.cashUsd/(entryPrice*(1+policy.feeRate))
  const qty=Math.floor(Math.min(maxByRisk,maxByCapital,maxByCash)*1e8)/1e8
  const cost=qty*entryPrice
  const fee=cost*policy.feeRate
  if (!Number.isFinite(qty) || qty<=0 || cost<policy.minOrderUsd) return 'ORDER_TOO_SMALL'
  if (state.cashUsd+1e-8<cost+fee) return 'INSUFFICIENT_PAPER_CASH'
  const id=symbol.replace('/','')+'-'+observation.candles.at(-1).start
  state.positions[symbol]={id,symbol,openedAt:new Date(nowMs).toISOString(),qty,
    entryPrice,entryCostUsd:cost,entryFeeUsd:fee,stopPrice,targetPrice,
    signalCandleStart:analysis.candleStart,analysisVersion:analysis.version}
  state.cashUsd -=cost+fee
  addEvent(state,'PAPER_ENTRY',{id,symbol,qty,entryPrice,feeUsd:fee,stopPrice,targetPrice,
    candleStart:analysis.candleStart, source:observation.source},nowMs)
  return 'OPENED'
}
export function step(previous, observations, nowMs=Date.now(), policy=POLICY) {
  // Pure step: feed must already be validated, no network or filesystem mutation.
  const state=structuredClone(verifyState(previous))
  if (!Array.isArray(observations) || observations.length!==policy.symbols.length)
    throw new Error('MISSING_MARKET_OBSERVATIONS')
  const expected=new Set(policy.symbols.map(x=>x.symbol))
  const seen=new Set()
  for(const item of observations){
    if(!expected.has(item.symbol) || seen.has(item.symbol))throw new Error('MARKET_SYMBOL_MISMATCH')
    seen.add(item.symbol)
    if(!item.quote || nowMs-item.quote.observedAt>60_000 ||
       item.quote.observedAt>nowMs+10_000 || !Number.isFinite(item.quote.bid) ||
       !Number.isFinite(item.quote.ask) || item.quote.bid<=0 ||
       item.quote.ask<item.quote.bid || !Array.isArray(item.candles))
      throw new Error('MARKET_QUOTE_INVALID_OR_STALE')
    const last=item.candles.at(-1)
    if(!last || !Number.isSafeInteger(last.start) ||
       nowMs-(last.start+policy.intervalMinutes*60)*1000>policy.maxCandleAgeMs ||
       (last.start+policy.intervalMinutes*60)*1000>nowMs-2000)
      throw new Error('MARKET_CANDLE_INVALID_OR_STALE')
  }
  const now=new Date(nowMs).toISOString()
  state.latestQuotes=Object.fromEntries(observations.map(x=>[x.symbol,x.quote]))
  state.latestSource='Kraken public REST'
  state.updatedAt=now
  state.runs++
  let equity=equityUsd(state)
  if(state.dayKey!==now.slice(0,10)){state.dayKey=now.slice(0,10);state.dayStartEquityUsd=equity}
  state.peakEquityUsd=Math.max(equity,state.peakEquityUsd)
  // Mark risk before any new entries; loss control never depends on AI recommendations.
  let block=guard(state,equity,policy)
  if(block && !state.halted){
    state.halted=true;state.haltReason=block;addEvent(state,'RISK_HALT',{reason:block,equity},nowMs)
  }
  // Stop and target monitoring always remains on, even after an entry kill switch.
  for(const obs of observations){
    const p=state.positions[obs.symbol]
    if(p){
      let reason=null
      if(obs.quote.bid<=p.stopPrice || (obs.candles.at(-1).start>p.signalCandleStart && obs.candles.at(-1).low<=p.stopPrice)) reason='STOP_LOSS'
      else if(obs.quote.bid>=p.targetPrice) reason='TAKE_PROFIT'
      if(reason) exitPosition(state,p,obs.quote,reason,nowMs,policy)
    }
  }
  equity=equityUsd(state)
  if(!state.halted){
    block=guard(state,equity,policy)
    if(block){state.halted=true;state.haltReason=block;addEvent(state,'RISK_HALT',{reason:block,equity},nowMs)}
  }
  for(const obs of observations){
    const last=obs.candles.at(-1)
    if(state.lastCandleStart[obs.symbol]===last.start) continue
    if(state.lastCandleStart[obs.symbol]>last.start) throw new Error('CANDLE_CLOCK_REVERSED')
    const analysis=analyze(obs.candles)
    const openPositions=Object.keys(state.positions).length
    const riskOpinion={name:'Risk Desk',
      verdict:state.halted || openPositions>=policy.maxOpenPositions?'BLOCK':'PASS',
      strength:1,evidence:{openPositions,maxOpenPositions:policy.maxOpenPositions,
        riskPerTrade:policy.riskPerTrade,dailyLossLimit:policy.dailyLossLimit}}
    const opinions=[...analysis.agents,riskOpinion]
    state.agents[obs.symbol]={ ...analysis, agents:opinions, observedAt:now }
    state.lastCandleStart[obs.symbol]=last.start
    addEvent(state,'AGENT_REVIEW',{symbol:obs.symbol,candleStart:last.start,
      signal:analysis.signal,agents:opinions.map(a=>({name:a.name,verdict:a.verdict}))},nowMs)
    const pos=state.positions[obs.symbol]
    if(pos && analysis.exitSignal==='EXIT_LONG') {
      exitPosition(state,pos,obs.quote,'STRATEGY_EXIT',nowMs,policy)
      continue
    }
    if(analysis.signal==='ENTER_LONG' && !state.halted && !pos) {
      const result=openPosition(state,obs,analysis,equityUsd(state),nowMs,policy)
      if(result!=='OPENED') addEvent(state,'RISK_REJECT',{symbol:obs.symbol,reason:result},nowMs)
    }
  }
  const finalEquity=equityUsd(state)
  state.peakEquityUsd=Math.max(state.peakEquityUsd,finalEquity)
  // One observation per UTC hour, not one per manual refresh. This is forward-only evidence.
  state.equitySamples ||= []
  const snapshot={at:now,equityUsd:finalEquity,cashUsd:state.cashUsd,
    positions:Object.keys(state.positions).length,closedTrades:state.trades.length}
  if(state.equitySamples.at(-1)?.at.slice(0,13)===now.slice(0,13)) state.equitySamples[state.equitySamples.length-1]=snapshot
  else state.equitySamples.push(snapshot)
  state.lastError=null
  return verifyState(state)
}
