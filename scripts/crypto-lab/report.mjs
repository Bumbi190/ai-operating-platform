// Read-only forward performance analysis. Refuses invented historical performance.
export function report(state) {
  if (!state || state.mode!=='PAPER_ONLY') throw new Error('PAPER_REPORT_ONLY')
  const samples=state.equitySamples || []
  const first=samples[0], last=samples.at(-1)
  const days=first && last ? Math.max(0,(Date.parse(last.at)-Date.parse(first.at))/86_400_000) : 0
  const expectedHours=first && last ? Math.floor((Date.parse(last.at)-Date.parse(first.at))/3_600_000)+1 : 0
  const coveragePct=expectedHours ? 100*samples.length/expectedHours : 0
  let highWater=state.startingEquityUsd
  let maxDrawdownPct=0
  for(const s of samples) {
    if(!Number.isFinite(s.equityUsd) || s.equityUsd<0) throw new Error('PAPER_SAMPLE_INVALID')
    highWater=Math.max(highWater,s.equityUsd)
    maxDrawdownPct=Math.max(maxDrawdownPct,100*(highWater-s.equityUsd)/highWater)
  }
  const winners=state.trades.filter(t=>t.pnlUsd>0)
  const losers=state.trades.filter(t=>t.pnlUsd<0)
  const grossWins=winners.reduce((sum,t)=>sum+t.pnlUsd,0)
  const grossLosses=losers.reduce((sum,t)=>sum-Math.abs(t.pnlUsd),0)
  const pnlUsd=last ? last.equityUsd-state.startingEquityUsd : 0
  const signalCounts={}
  for(const e of state.journal) if(e.type==='AGENT_REVIEW') {
    const key=e.payload.signal || 'UNKNOWN'
    signalCounts[key]=(signalCounts[key]||0)+1
  }
  return {
    strategy:state.strategy, mode:'PAPER_ONLY',
    startedAt:first?.at || null, lastSampleAt:last?.at || null,
    elapsedDays:Number(days.toFixed(3)), samples:samples.length,
    expectedHourlySamples:expectedHours, coveragePct:Number(coveragePct.toFixed(2)),
    capitalUsd:state.startingEquityUsd,
    equityUsd:last?.equityUsd ?? null, netPnlUsd:Number(pnlUsd.toFixed(2)),
    returnPct:last?Number((100*pnlUsd/state.startingEquityUsd).toFixed(3)):null,
    maxObservedDrawdownPct:Number(maxDrawdownPct.toFixed(3)),
    closedTrades:state.trades.length,wins:winners.length,losses:losers.length,
    winRatePct:state.trades.length ? Number((100*winners.length/state.trades.length).toFixed(2)):null,
    profitFactor:losers.length ? Number((grossWins/Math.abs(grossLosses)).toFixed(3)):null,
    modeledClosedFeesUsd:Number(state.trades.reduce((sum,t)=>sum+t.feesUsd,0).toFixed(2)),
    signalCounts,
    comparable:days>=30 && coveragePct>=80,
    warning:days<30 ? 'Less than 30 days of forward paper trading; not enough to compare.' :
      coveragePct<80 ? 'Insufficient hourly observation coverage.' :
      'Comparison gate passed for coverage, but no claim of profitability.',
  }
}
