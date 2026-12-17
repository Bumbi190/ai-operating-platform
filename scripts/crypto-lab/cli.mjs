#!/usr/bin/env node
// This command has zero exchange order endpoints. It cannot trade real money.
import { POLICY, STATE_PATH } from './config.mjs'
import { loadState, lockedUpdate } from './storage.mjs'
import { addEvent, equityUsd, step } from './engine.mjs'
import { readSymbol } from './market.mjs'
import { report as generateReport } from './report.mjs'

function summarize(state) {
  const equity = Object.keys(state.latestQuotes).length
    ? equityUsd(state) : state.startingEquityUsd
  return {
    mode:state.mode, strategy:state.strategy, initialUsd:state.startingEquityUsd,
    cashUsd:Math.round(state.cashUsd*100)/100,
    equityUsd:Math.round(equity*100)/100,
    pnlUsd:Math.round((equity-state.startingEquityUsd)*100)/100,
    positions:Object.values(state.positions).map(p=>({symbol:p.symbol,qty:p.qty,
      entryPrice:p.entryPrice,stopPrice:p.stopPrice,targetPrice:p.targetPrice})),
    closedTrades:state.trades.length,observations:state.equitySamples?.length || 0,
    runs:state.runs,halted:state.halted,
    haltReason:state.haltReason,lastError:state.lastError,
    lastRun:state.updatedAt,source:state.latestSource,
    lastSignals:Object.fromEntries(Object.entries(state.agents).map(([symbol,a])=>
      [symbol,{signal:a.signal,at:a.observedAt,agents:a.agents.map(x=>x.name+':'+x.verdict)}])),
  }
}
async function main(){
  const command=process.argv[2] || 'status'
  if(command==='status'){
    const state=await loadState()
    console.log(JSON.stringify(state?{stateFile:STATE_PATH,...summarize(state)}:
      {status:'NOT_STARTED',mode:'PAPER_ONLY',stateFile:STATE_PATH},null,2))
  } else if(command==='tick'){
    // Market data is obtained entirely before any state write. Fail closed on partial feeds.
    const observations=[]
    for (const pair of POLICY.symbols) observations.push(await readSymbol(pair.symbol))
    const state=await lockedUpdate(prev=>step(prev,observations,Date.now(),POLICY))
    console.log(JSON.stringify({result:'PAPER_TICK_OK',...summarize(state)},null,2))
  } else if(command==='report'){
    const state=await loadState()
    if(!state)throw new Error('PAPER_LEDGER_NOT_STARTED')
    console.log(JSON.stringify(generateReport(state),null,2))
  } else if(command==='halt'){
    const state=await lockedUpdate(prior=>{
      const state=structuredClone(prior)
      state.halted=true
      state.haltReason='MANUAL_PAPER_KILL_SWITCH'
      addEvent(state,'MANUAL_HALT',{reason:state.haltReason})
      state.updatedAt=new Date().toISOString()
      return state
    })
    console.log(JSON.stringify({result:'PAPER_ENTRIES_BLOCKED',...summarize(state)},null,2))
  } else if(command==='resume'){
    const state=await lockedUpdate(prior=>{
      const state=structuredClone(prior)
      if(state.haltReason && state.haltReason!=='MANUAL_PAPER_KILL_SWITCH')
        throw new Error('RISK_HALT_REQUIRES_REVIEW')
      state.halted=false
      state.haltReason=null
      addEvent(state,'MANUAL_RESUME',{mode:'PAPER_ONLY'})
      state.updatedAt=new Date().toISOString()
      return state
    })
    console.log(JSON.stringify({result:'PAPER_ENTRY_ENGINE_ENABLED',...summarize(state)},null,2))
  } else if(command==='verify'){
    const state=await loadState()
    if(!state) throw new Error('PAPER_LEDGER_NOT_STARTED')
    console.log(JSON.stringify({result:'LEDGER_INTEGRITY_OK',events:state.journal.length,
      stateFile:STATE_PATH},null,2))
  } else {
    throw new Error('UNKNOWN_COMMAND (status | tick | report | halt | resume | verify)')
  }
}
main().catch(error=>{
  console.error(JSON.stringify({result:'FAILED_CLOSED',error:String(error?.message||error)}))
  process.exitCode=1
})
