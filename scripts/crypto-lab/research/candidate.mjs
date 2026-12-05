// v1.1 EXPERIMENT: no connection to live/paper runner; rules are fixed ex ante.
import {ema,rsi,atr} from '../agents.mjs'
export const CANDIDATE_VERSION='crypto-breakout-confirmed-v1.1-research'
export function analyzeV11(candles){
  if(!Array.isArray(candles)||candles.length<160)
    throw new Error('RESEARCH_NEEDS_160_CLOSED_CANDLES')
  const closes=candles.map(x=>x.close)
  const last=candles.at(-1),price=last.close
  const fast=ema(closes,12),slow=ema(closes,26)
  const medium=ema(closes,50),long=ema(closes,100)
  const priorSlow=ema(closes.slice(0,-4),26)
  const priorLong=ema(closes.slice(0,-24),100)
  const relativeStrength=rsi(closes,14)
  const typicalVolume=candles.slice(-25,-1).reduce((a,c)=>a+c.volume,0)/24
  const volumeRatio=typicalVolume>0?last.volume/typicalVolume:0
  const resistance=Math.max(...candles.slice(-25,-1).map(c=>c.high))
  const averageRange=atr(candles,14)
  const stopFraction=Math.max(0.006,Math.min(0.06,2*averageRange/price))
  // Conservative research assumption: taker fee 0.25% both sides,
  // slippage 0.10% both sides, plus 0.075% half-spread both sides.
  const estimatedRoundTripCostFraction=2*(0.0025+0.001+0.00075)
  const conditions={
    risingTrend:fast>slow && slow>priorSlow && price>medium,
    broaderTrend:medium>long && long>priorLong,
    confirmedBreakout:price>resistance*1.0005,
    rsiInRange:relativeStrength>=55 && relativeStrength<=73,
    volumeConfirmed:volumeRatio>=1.10,
    volatilityWithinBounds:averageRange/price>=0.003 &&
      averageRange/price<=0.04,
    targetBeatsCosts:2*stopFraction>=2*estimatedRoundTripCostFraction,
  }
  const eligible=Object.values(conditions).every(Boolean)
  const sell=fast<slow && relativeStrength<43
  return {version:CANDIDATE_VERSION,signal:eligible?'ENTER_LONG':'WAIT',
    exitSignal:sell?'EXIT_LONG':'HOLD',atr:averageRange,candleStart:last.start,
    conditions, evidence:{rsi14:relativeStrength,volumeRatio,resistance,
      fast,slow,medium,long,stopFraction,estimatedRoundTripCostFraction}}
}
