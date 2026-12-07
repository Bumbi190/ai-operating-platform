import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCoinbase} from './history.mjs'
import {analyzeV11,CANDIDATE_VERSION} from './candidate.mjs'
import {simulate} from './backtest.mjs'

const START=Date.parse('2026-07-01T00:00:00Z')/1000
function fixture(n=280){
  const one=[]
  const two=[]
  for(let i=0;i<n;i++){
    const start=START+i*3600
    const base=1000+i*4
    const c={start,open:base-4,close:base,high:base+2,low:base-6,volume:100+i%7}
    one.push(c)
    const b=2000+i*2
    two.push({start,open:b-2,close:b,high:b+1,low:b-3,volume:200+i%7})
  }
  return {'BTC/USD':one,'ETH/USD':two}
}
test('history rejects malformed and unfinished candles',()=>{
  const valid=[START,100,103,101,102,12]
  assert.equal(parseCoinbase([valid],(START+3600)*1000).length,1)
  assert.equal(parseCoinbase([valid],(START+1800)*1000).length,0)
  assert.throws(()=>parseCoinbase([[START,104,103,101,102,12]],(START+3600)*1000),/BAD_OHLCV/)
  assert.throws(()=>parseCoinbase([[START,100,103,101,102,-1]],(START+3600)*1000),/BAD_OHLCV/)
})
test('candidate is deterministic and requires history',()=>{
  assert.throws(()=>analyzeV11(fixture(100)['BTC/USD']),/160/)
  const a=analyzeV11(fixture(200)['BTC/USD'])
  const b=analyzeV11(fixture(200)['BTC/USD'])
  assert.deepEqual(a,b)
  assert.equal(a.version,CANDIDATE_VERSION)
  assert.equal(Object.keys(a.conditions).length,7)
})
test('simulation is offline research only and has bounded accounting',()=>{
  const data=fixture()
  for(const strategy of ['baseline','candidate']){
    const result=simulate(data,{strategy,startIndex:160,endIndex:260})
    assert.equal(result.mode,'HISTORICAL_BACKTEST_ONLY')
    assert.ok(Number.isFinite(result.totalReturnPct))
    assert.ok(result.endingUsd>=0)
    assert.ok(result.feeUsd>=0)
    assert.ok(result.entries>=result.closedTrades)
    assert.equal(result.samples,100)
    assert.ok(result.maxDrawdownPct>=0)
  }
})
test('simulation cannot see future bars outside evaluated period',()=>{
  const original=fixture(280)
  const before=simulate(original,{strategy:'baseline',startIndex:160,endIndex:220})
  const altered=structuredClone(original)
  for(const symbol of Object.keys(altered)){
    for(let i=220;i<280;i++){
      altered[symbol][i].open*=8
      altered[symbol][i].close*=8
      altered[symbol][i].high*=8
      altered[symbol][i].low*=8
    }
  }
  const after=simulate(altered,{strategy:'baseline',startIndex:160,endIndex:220})
  assert.deepEqual(after,before)
})
test('historical test refuses unaligned or incomplete symbols',()=>{
  const data=fixture()
  const wrong=structuredClone(data)
  wrong['ETH/USD'][191].start+=3600
  assert.throws(()=>simulate(wrong,{startIndex:160,endIndex:230}),/UNALIGNED/)
  assert.throws(()=>simulate({'BTC/USD':data['BTC/USD']},{startIndex:160,endIndex:230}),/MISSING_ASSET/)
  assert.throws(()=>simulate(data,{startIndex:160,endIndex:161}),/BAD_PERIOD/)
})
