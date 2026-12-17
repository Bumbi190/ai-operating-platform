import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { POLICY } from './config.mjs'
import { parseCandles, parseQuote } from './market.mjs'
import { analyze, ema, rsi, atr } from './agents.mjs'
import { createState, step, verifyState, equityUsd, addEvent } from './engine.mjs'
import { loadState, saveState, lockedUpdate } from './storage.mjs'

const NOW=Date.parse('2026-11-13T16:05:00Z')
const LAST_START=Math.floor(NOW/1000/3600)*3600-3600
function candles(base=30_000, change=1, count=55) {
  return Array.from({length:count},(_,i)=>{
    const close=base+i*change
    return {start:LAST_START-(count-1-i)*3600,open:close-change,
      high:Math.max(close,close-change)+1,low:Math.min(close,close-change)-1,
      close,volume:100}
  })
}
function observation(symbol, base=30_000, change=1, nowMs=NOW) {
  const data=candles(base,change)
  const last=data.at(-1).close
  return {symbol,candles:data,quote:{ask:last*1.0002,bid:last,observedAt:nowMs,spreadRate:0.0002},
    source:'TEST_FIXTURE'}
}
function fixture(nowMs=NOW) {return [observation('BTC/USD',30_000,200,nowMs),
  observation('ETH/USD',2000,40,nowMs)]}

test('fixed limits never authorize live trading',()=>{
  assert.equal(POLICY.mode,'PAPER_ONLY')
  assert.equal(POLICY.symbols.length,2)
  assert.ok(POLICY.riskPerTrade<=0.005)
  assert.equal(POLICY.maxOpenPositions,2)
})
test('market parser drops unfinished bars and checks gaps',()=>{
  const rows=candles().map(c=>[c.start,c.open,c.high,c.low,c.close,0,c.volume,1])
  rows.push([LAST_START+3600,12,13,11,12,0,100,1])
  const parsed=parseCandles({XXBTZUSD:rows},NOW)
  assert.equal(parsed.length,55)
  const bad=structuredClone(rows)
  bad[20][0]+=123
  assert.throws(()=>parseCandles({XXBTZUSD:bad},NOW),/MARKET_GAP/)
  assert.throws(()=>parseCandles({XXBTZUSD:rows},NOW+4*3600*1000),/STALE/)
})
test('quote rejects inverted and extreme spreads',()=>{
  assert.equal(parseQuote({XXBTZUSD:{a:['100.5'],b:['100'] }},NOW).bid,100)
  assert.throws(()=>parseQuote({XXBTZUSD:{a:['99'],b:['100']}},NOW),/INVERTED/)
  assert.throws(()=>parseQuote({XXBTZUSD:{a:['110'],b:['100']}},NOW),/SPREAD/)
})
test('analysis agents make deterministic, explainable entry signal',()=>{
  assert.ok(ema([1,2,3,4,5,6],3)>2)
  assert.equal(rsi([1,1,1,1,1,1,1,1,1,1,1,1,1,1,1]),50)
  assert.ok(atr(candles())>0)
  const result=analyze(candles(30_000,200))
  assert.equal(result.agents.length,4)
  assert.equal(result.signal,'ENTER_LONG')
  assert.equal(result.agents[0].name,'Trend Agent')
})
test('paper engine charges fees, opens only capped long positions, idempotent per candle',()=>{
  const input=fixture()
  const state=step(createState(NOW),input,NOW)
  assert.equal(state.mode,'PAPER_ONLY')
  assert.equal(Object.keys(state.positions).length,2)
  assert.ok(state.cashUsd<10_000)
  for(const pos of Object.values(state.positions)) {
    assert.ok(pos.entryCostUsd<=10_000*POLICY.maxCapitalPerTrade+0.01)
    assert.ok(pos.qty>0)
    assert.ok(pos.stopPrice<pos.entryPrice)
    assert.ok(pos.targetPrice>pos.entryPrice)
  }
  const repeat=step(state,input,NOW+3_000)
  assert.deepEqual(Object.keys(repeat.positions),Object.keys(state.positions))
  assert.equal(repeat.journal.length,state.journal.length)
  assert.equal(repeat.runs,state.runs+1)
  assert.equal(verifyState(repeat).mode,'PAPER_ONLY')
  assert.ok(equityUsd(repeat)<10_000)
})
test('stop loss uses current adverse bid and records net realized PnL',()=>{
  const data=fixture()
  const initial=step(createState(NOW),data,NOW)
  const next=structuredClone(data)
  next[0].quote.bid=initial.positions['BTC/USD'].stopPrice*0.5
  next[0].quote.ask=next[0].quote.bid*1.0002
  next[0].quote.observedAt=NOW+3000
  next[1].quote.observedAt=NOW+3000
  const after=step(initial,next,NOW+3000)
  assert.equal(after.positions['BTC/USD'],undefined)
  assert.equal(after.trades.length,1)
  assert.equal(after.trades[0].reason,'STOP_LOSS')
  assert.ok(after.trades[0].pnlUsd<0)
  assert.ok(after.halted) // Large gap triggers deterministic daily loss switch.
})
test('stale, duplicate, missing and future market data fail closed',()=>{
  const s=createState(NOW)
  assert.throws(()=>step(s,fixture().slice(0,1),NOW),/MISSING_MARKET/)
  const dup=fixture(); dup[1].symbol='BTC/USD'
  assert.throws(()=>step(s,dup,NOW),/SYMBOL_MISMATCH/)
  const old=fixture();old[0].quote.observedAt=NOW-100_000
  assert.throws(()=>step(s,old,NOW),/STALE/)
  const future=fixture();future[0].candles.at(-1).start=LAST_START+3600
  assert.throws(()=>step(s,future,NOW),/INVALID_OR_STALE/)
})
test('audit hash chain detects corrupted events',()=>{
  const s=createState(NOW)
  addEvent(s,'TEST',{scope:'paper'},NOW)
  verifyState(s)
  s.journal[0].payload.scope='live'
  assert.throws(()=>verifyState(s),/LEDGER_HASH_MISMATCH/)
})
test('disk state is atomic, locked, readable and reversible in temp isolation',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'omnira-crypto-tests-'))
  const file=path.join(dir,'test.json')
  try {
    const state=await lockedUpdate(async s=>{
      addEvent(s,'CREATED',{test:true},NOW)
      return s
    },{dir,path:file,nowMs:NOW})
    assert.equal((await loadState(file)).journal.length,1)
    assert.equal(state.mode,'PAPER_ONLY')
    const read=JSON.parse(await readFile(file,'utf8'))
    read.journal[0].type='TAMPERED'
    await writeFile(file,JSON.stringify(read))
    await assert.rejects(loadState(file),/HASH_MISMATCH/)
    await assert.rejects(saveState(read,file),/HASH_MISMATCH/)
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('manual kill switch blocks opening even when agents say ENTER_LONG',()=>{
  const initial=createState(NOW)
  initial.halted=true
  initial.haltReason='MANUAL_PAPER_KILL_SWITCH'
  const after=step(initial,fixture(),NOW)
  assert.equal(Object.keys(after.positions).length,0)
  assert.equal(after.agents['BTC/USD'].signal,'ENTER_LONG')
  assert.equal(after.haltReason,'MANUAL_PAPER_KILL_SWITCH')
})
test('hourly candle stop touch is treated as stop, even if bid recovers',()=>{
  const opened=step(createState(NOW),fixture(),NOW)
  const stop=opened.positions['BTC/USD'].stopPrice
  const nextTime=NOW+3600_000
  const newer=fixture(nextTime)
  newer.forEach(item=>{
    item.candles=item.candles.map(c=>({...c,start:c.start+3600}))
  })
  newer[0].candles.at(-1).low=stop*0.98
  newer[0].quote.bid=stop*1.015
  newer[0].quote.ask=stop*1.0152
  const after=step(opened,newer,nextTime)
  const trade=after.trades.find(t=>t.symbol==='BTC/USD')
  assert.equal(trade?.reason,'STOP_LOSS')
  assert.ok(trade.exitPrice<=stop)
  assert.ok(trade.pnlUsd<0)
})
test('ledger survives second atomic update without duplicating entries',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'omnira-crypto-updates-'))
  const file=path.join(dir,'ledger.json')
  try{
    const first=await lockedUpdate(s=>step(s,fixture(),NOW),{dir,path:file,nowMs:NOW})
    const second=await lockedUpdate(s=>step(s,fixture(NOW+3000),NOW+3000),{dir,path:file,nowMs:NOW+3000})
    assert.equal(first.journal.length,second.journal.length)
    assert.equal(second.runs,2)
    assert.equal((await loadState(file)).mode,'PAPER_ONLY')
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('Risk Desk is visible as the fifth agent but never issues execution authority',()=>{
  const result=step(createState(NOW),fixture(),NOW)
  const agents=result.agents['BTC/USD'].agents
  assert.equal(agents.length,5)
  assert.equal(agents.at(-1).name,'Risk Desk')
  const halted=createState(NOW)
  halted.halted=true
  halted.haltReason='MANUAL_PAPER_KILL_SWITCH'
  const blocked=step(halted,fixture(),NOW)
  assert.equal(blocked.agents['BTC/USD'].agents.at(-1).verdict,'BLOCK')
  assert.equal(Object.keys(blocked.positions).length,0)
})

test('forward report is coverage-based and never calls one run a month',async()=>{
  const {report}=await import('./report.mjs')
  const first=step(createState(NOW),fixture(),NOW)
  const repeated=step(first,fixture(NOW+3000),NOW+3000)
  assert.equal(repeated.equitySamples.length,1)
  const data=report(repeated)
  assert.equal(data.samples,1)
  assert.equal(data.comparable,false)
  assert.equal(data.closedTrades,0)
  assert.equal(data.profitFactor,null)
  assert.ok(data.warning.includes('Less than 30 days'))
})
