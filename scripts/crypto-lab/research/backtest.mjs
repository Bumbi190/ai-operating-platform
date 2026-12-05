// Forward-only candle backtester. NO real execution. Models taker fees,
// fixed adverse spread, slippage, stop-first when the bar hits stop and target.
// Research simulations are never presented as actual paper/live fills.
import {analyze} from '../agents.mjs'
import {POLICY} from '../config.mjs'
import {analyzeV11} from './candidate.mjs'
import {readHistory} from './history.mjs'

const EXECUTION_ADVERSE=POLICY.slippageRate+0.00075 // spread half + slippage; fees separately
const HOUR=3600
const ASSETS=['BTC/USD','ETH/USD']

export function simulate(assetRows, {strategy='baseline', startIndex=160, endIndex=null}={}){
  if(!['baseline','candidate'].includes(strategy))throw new Error('RESEARCH_UNKNOWN_STRATEGY')
  if(!assetRows || !ASSETS.every(x=>Array.isArray(assetRows[x])))
    throw new Error('RESEARCH_MISSING_ASSET')
  const count=assetRows[ASSETS[0]].length
  if(!ASSETS.every(symbol=>assetRows[symbol].length===count))
    throw new Error('RESEARCH_MISMATCHED_HISTORY')
  for(let i=0;i<count;i++){
    const t=assetRows[ASSETS[0]][i].start
    if(!ASSETS.every(symbol=>assetRows[symbol][i].start===t))
      throw new Error('RESEARCH_UNALIGNED_HISTORY')
    if(i>0 && t-assetRows[ASSETS[0]][i-1].start!==HOUR)
      throw new Error('RESEARCH_HISTORY_GAP')
  }
  endIndex=endIndex??count
  if(startIndex<160||endIndex>count||endIndex-startIndex<48)
    throw new Error('RESEARCH_BAD_PERIOD')
  let cash=POLICY.initialCash,peakEquity=cash,dayStartEquity=cash
  let day='',halted=false,haltReason=null
  const positions=new Map(), closed=[], equitySamples=[]
  const pending={}
  const lastLossIndex={}
  let acceptedSignals=0,rejectedSignals=0
  let openCount=0

  const mark=(i)=>{
    let equity=cash
    for(const [symbol,p] of positions){
      const close=assetRows[symbol][i].close*(1-0.00075)
      equity+=p.qty*close
    }
    return equity
  }
  const markOpen=(i)=>{
    let equity=cash
    for(const [symbol,p] of positions) equity+=p.qty*assetRows[symbol][i].open*(1-0.00075)
    return equity
  }
  const exit=(symbol,p,rawPrice,i,reason)=>{
    const price=rawPrice*(1-EXECUTION_ADVERSE)
    const proceeds=price*p.qty
    const fee=proceeds*POLICY.feeRate
    cash+=proceeds-fee
    const pnl=proceeds-fee-p.cost-p.entryFee
    const trade={
      symbol,openedAt:p.openedAt,closedAt:assetRows[symbol][i].start,
      reason,entryPrice:p.entryPrice,exitPrice:price,pnlUsd:pnl,
      feesUsd:p.entryFee+fee,qty:p.qty,
    }
    closed.push(trade)
    positions.delete(symbol)
    if(pnl<0)lastLossIndex[symbol]=i
  }
  const riskCheck=(equity)=>{
    peakEquity=Math.max(peakEquity,equity)
    if(!halted && (peakEquity-equity)/peakEquity>=POLICY.maxTotalDrawdown){
      halted=true;haltReason='MAX_DRAWDOWN'
    }
    if(!halted && (dayStartEquity-equity)/dayStartEquity>=POLICY.dailyLossLimit){
      halted=true;haltReason='DAILY_LOSS_LIMIT'
    }
  }
  for(let i=startIndex;i<endIndex;i++){
    const stamp=assetRows[ASSETS[0]][i].start
    const currentDay=new Date(stamp*1000).toISOString().slice(0,10)
    if(day!==currentDay){
      day=currentDay
      dayStartEquity=(i>startIndex)?mark(i-1):POLICY.initialCash
    }
    riskCheck(i>startIndex?mark(i-1):cash)
    // All signals were computed at the PREVIOUS bar close, before this bar exists.
    for(const symbol of ASSETS){
      const p=positions.get(symbol), bar=assetRows[symbol][i]
      if(p && pending[symbol]?.exitSignal==='EXIT_LONG')
        exit(symbol,p,bar.open,i,'STRATEGY_EXIT')
    }
    // Opening decisions see ONLY past candles and this bar's open.
    riskCheck(markOpen(i))
    for(const symbol of ASSETS){
      const proposal=pending[symbol],bar=assetRows[symbol][i]
      if(proposal?.signal!=='ENTER_LONG')continue
      acceptedSignals++
      const cap=strategy==='candidate'?1:POLICY.maxOpenPositions
      const cooled= strategy==='baseline' || lastLossIndex[symbol]===undefined ||
        i-lastLossIndex[symbol]>=24
      if(halted || positions.has(symbol) || positions.size>=cap || !cooled){
        rejectedSignals++;continue
      }
      const entryPrice=bar.open*(1+EXECUTION_ADVERSE)
      const stopFraction=Math.max(POLICY.minStopFraction,
        Math.min(POLICY.maxStopFraction,2*proposal.atr/entryPrice))
      const stopPrice=entryPrice*(1-stopFraction)
      const targetPrice=entryPrice+POLICY.rewardMultiple*(entryPrice-stopPrice)
      const perUnitRisk=entryPrice-stopPrice+
        entryPrice*POLICY.feeRate + stopPrice*(POLICY.feeRate+POLICY.slippageRate+0.00075)
      const equity=markOpen(i)
      const quantity=Math.floor(Math.min(
        equity*POLICY.riskPerTrade/perUnitRisk,
        equity*POLICY.maxCapitalPerTrade/(entryPrice*(1+POLICY.feeRate)),
        cash/(entryPrice*(1+POLICY.feeRate)))*1e8)/1e8
      const cost=quantity*entryPrice,entryFee=cost*POLICY.feeRate
      if(quantity<=0||cost<POLICY.minOrderUsd || cost+entryFee>cash+1e-8){
        rejectedSignals++;continue
      }
      cash-=cost+entryFee
      positions.set(symbol,{symbol,qty:quantity,cost,entryFee,
        entryPrice,stopPrice,targetPrice,openedAt:stamp})
      openCount++
    }
    // Observe the current bar's highs/lows only AFTER opening decisions.
    // If both stop and target were touched, pessimistically fill stop first.
    for(const symbol of ASSETS){
      const p=positions.get(symbol),bar=assetRows[symbol][i]
      if(!p)continue
      if(bar.low<=p.stopPrice)
        exit(symbol,p,Math.min(p.stopPrice,bar.open),i,'STOP_LOSS')
      else if(bar.high>=p.targetPrice)
        exit(symbol,p,p.targetPrice,i,'TAKE_PROFIT')
    }
    riskCheck(mark(i))
    const equity=mark(i)
    equitySamples.push({time:stamp,equity})
    // At close, emit candidate signals for NEXT bar only.
    for(const symbol of ASSETS){
      const history=assetRows[symbol].slice(0,i+1)
      pending[symbol]= strategy==='baseline' ? analyze(history) : analyzeV11(history)
    }
  }
  const finalEquity=equitySamples.at(-1).equity
  const highWater=equitySamples.reduce((peak,s)=>Math.max(peak,s.equity),POLICY.initialCash)
  let peak=POLICY.initialCash,maxDrawdown=0
  for(const sample of equitySamples){
    peak=Math.max(peak,sample.equity)
    maxDrawdown=Math.max(maxDrawdown,(peak-sample.equity)/peak*100)
  }
  const wins=closed.filter(x=>x.pnlUsd>0),losses=closed.filter(x=>x.pnlUsd<0)
  const grossWins=wins.reduce((sum,t)=>sum+t.pnlUsd,0)
  const grossLosses=losses.reduce((sum,t)=>sum+Math.abs(t.pnlUsd),0)
  return {
    source:'Coinbase public OHLC; simulated next-open fills',
    strategy,mode:'HISTORICAL_BACKTEST_ONLY',
    start:new Date(assetRows[ASSETS[0]][startIndex].start*1000).toISOString(),
    end:new Date(assetRows[ASSETS[0]][endIndex-1].start*1000).toISOString(),
    startingUsd:POLICY.initialCash,endingUsd:Number(finalEquity.toFixed(2)),
    totalReturnPct:Number(((finalEquity/POLICY.initialCash-1)*100).toFixed(3)),
    maxDrawdownPct:Number(maxDrawdown.toFixed(3)),closedTrades:closed.length,
    wins:wins.length,losses:losses.length,
    winRatePct:closed.length?Number((wins.length/closed.length*100).toFixed(2)):null,
    profitFactor:grossLosses?Number((grossWins/grossLosses).toFixed(3)):null,
    feeUsd:Number(closed.reduce((sum,t)=>sum+t.feesUsd,0).toFixed(2)),
    acceptedSignals,rejectedSignals,entries:openCount,
    remainingPositions:positions.size,halted,haltReason,
    stopLosses:closed.filter(x=>x.reason==='STOP_LOSS').length,
    samples:equitySamples.length,
    costAssumptions:{feePerSide:POLICY.feeRate,slippagePerSide:POLICY.slippageRate,
      spreadHalfPerSide:0.00075,borrowCost:0},
  }
}
export function splitHistory(history,holdoutDays=30){
  const first=history.assets['BTC/USD']
  const second=history.assets['ETH/USD']
  const count=Math.min(first.length,second.length)
  if(count<holdoutDays*24+1000)throw new Error('NOT_ENOUGH_INDEPENDENT_HISTORY')
  // Coinbase timestamp gaps are already rejected by history downloader.
  const data={'BTC/USD':first,'ETH/USD':second}
  const split=count-holdoutDays*24
  return {
    development:{startIndex:160,endIndex:split},
    holdout:{startIndex:split,endIndex:count},data,
  }
}
if(process.argv[1] && import.meta.url === new URL('file:///'+process.argv[1].replace(/\\/g,'/')).href){
  readHistory().then(history=>{
    const {development,holdout,data}=splitHistory(history)
    const output={
      asOf:history.retrievedAt,source:history.source,
      limitations:[
        'Historical backtests are not live paper fills and cannot prove profitability.',
        'Coinbase history differs from Kraken execution and quotes.',
        '1-hour OHLC cannot resolve intrabar order; stop-first is conservative.',
        'Strategy 1.1 rules were chosen after looking at version 1.0 paper results.',
      ],
      development:{baseline:simulate(data,{strategy:'baseline',...development}),
        candidate:simulate(data,{strategy:'candidate',...development})},
      holdout:{baseline:simulate(data,{strategy:'baseline',...holdout}),
        candidate:simulate(data,{strategy:'candidate',...holdout})},
    }
    console.log(JSON.stringify(output,null,2))
  }).catch(e=>{console.error('RESEARCH_BACKTEST_FAILED_CLOSED',e.message);process.exitCode=1})
}
