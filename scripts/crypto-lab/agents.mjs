// Deterministic analysis agents; no claim of ML accuracy or profitability.
export function ema(values, length) {
  if (values.length < length || length < 2) throw new Error('EMA_HISTORY')
  let e = values.slice(0, length).reduce((a,b)=>a+b,0)/length
  const k = 2/(length+1)
  for (const n of values.slice(length)) e = n*k+e*(1-k)
  return e
}
export function rsi(closes, length=14) {
  if (closes.length < length+1) throw new Error('RSI_HISTORY')
  const differences = closes.slice(1).map((c,i)=>c-closes[i])
  const selected = differences.slice(-length)
  const gains = selected.reduce((a,d)=>a+Math.max(d,0),0)/length
  const losses = selected.reduce((a,d)=>a+Math.max(-d,0),0)/length
  if (losses===0) return gains===0?50:100
  return 100-100/(1+gains/losses)
}
export function atr(candles, length=14) {
  if (candles.length < length+1) throw new Error('ATR_HISTORY')
  const values = []
  for (let i=candles.length-length;i<candles.length;i++) {
    const c=candles[i], previous=candles[i-1]
    values.push(Math.max(c.high-c.low,Math.abs(c.high-previous.close),Math.abs(c.low-previous.close)))
  }
  return values.reduce((a,b)=>a+b,0)/length
}
function opinion(name, verdict, strength, evidence) {
  return { name, verdict, strength: Math.max(0, Math.min(1, strength)), evidence }
}
export function analyze(candles) {
  if (!Array.isArray(candles) || candles.length < 45) throw new Error('AGENT_HISTORY_INSUFFICIENT')
  const close = candles.map(c=>c.close)
  const last = candles.at(-1)
  const e12=ema(close,12), e26=ema(close,26)
  const old12=ema(close.slice(0,-1),12), old26=ema(close.slice(0,-1),26)
  const trendUp = e12>e26 && e12>=old12 && e26>=old26
  const trendDown = e12<e26 && e12<=old12
  const trend = opinion('Trend Agent',trendUp?'BUY':trendDown?'SELL':'HOLD',
    Math.min(1,Math.abs(e12-e26)/last.close*100), {ema12:e12,ema26:e26})
  const priorHigh = Math.max(...candles.slice(-21,-1).map(c=>c.high))
  const priorLow = Math.min(...candles.slice(-21,-1).map(c=>c.low))
  const breakout = opinion('Breakout Agent',last.close>priorHigh?'BUY':last.close<priorLow?'SELL':'HOLD',
    Math.min(1,Math.abs(last.close-priorHigh)/priorHigh*40),{priorHigh,priorLow})
  const relativeStrength=rsi(close)
  const volumeAverage=candles.slice(-21,-1).reduce((sum,c)=>sum+c.volume,0)/20
  const momentumUp=relativeStrength>=54 && relativeStrength<=75 && last.volume>=volumeAverage*0.75
  const momentumDown=relativeStrength<43
  const momentum=opinion('Momentum Agent',momentumUp?'BUY':momentumDown?'SELL':'HOLD',
    Math.min(1,Math.abs(relativeStrength-50)/25),{rsi14:relativeStrength,volumeRatio:volumeAverage>0?last.volume/volumeAverage:0})
  const averageRange=atr(candles)
  const fraction=averageRange/last.close
  const volatilityOk=fraction>=0.002 && fraction<=0.05
  const volatility=opinion('Volatility Agent',volatilityOk?'PASS':'BLOCK',
    Math.min(1,fraction*100), {atr14:averageRange,atrFraction:fraction})
  // Explicit strategy version, fixed rules. Neither an agent nor an LLM can place orders.
  const enterLong=trend.verdict==='BUY' &&
    (breakout.verdict==='BUY' || momentum.verdict==='BUY') &&
    volatility.verdict==='PASS'
  return {
    version:'crypto-consensus-v1.0',
    agents:[trend,breakout,momentum,volatility],
    signal:enterLong?'ENTER_LONG':'WAIT',
    exitSignal:trend.verdict==='SELL' && momentum.verdict==='SELL' ? 'EXIT_LONG' : 'HOLD',
    atr:averageRange,
    candleStart:last.start,
  }
}
