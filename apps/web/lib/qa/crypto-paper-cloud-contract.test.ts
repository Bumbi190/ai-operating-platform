import {describe,it,expect} from 'vitest'
import {validateCloudSubmission,asCloudSnapshot} from '../crypto-lab/cloud-contract'

const now='2026-12-05T11:00:00.000Z'
const sample=()=>({
  sequence:517,generatedAt:now,
  payload:{
    schemaVersion:1,mode:'PAPER_ONLY',strategy:'crypto-consensus-v1.0',
    updatedAt:now,runs:517,
    startingEquityUsd:10_000,cashUsd:9497.12,equityUsd:9497.12,
    pnlUsd:-502.88,halted:false,haltReason:null,lastError:null,
    latestSource:'Kraken public REST',
    latestQuotes:{
      'BTC/USD':{bid:90000,ask:90001},
      'ETH/USD':{bid:3000,ask:3001},
    },
    agents:{'BTC/USD':{signal:'WAIT',observedAt:now,
      agents:[{name:'Trend Agent',verdict:'SELL'}]}},
    positions:{},closedTradesTotal:19,trades:[],
    journal:[{seq:1062,at:now,type:'AGENT_REVIEW',payload:{symbol:'BTC/USD'}}],
    ledgerTip:{seq:1062,hash:'a'.repeat(64)},
    equitySamples:[
      {at:'2026-12-05T10:00:00.000Z',equityUsd:9497.12},
      {at:'2026-12-05T11:00:00.000Z',equityUsd:9497.12},
    ],
    report:{elapsedDays:22,coveragePct:98.1,netPnlUsd:-502.88,
      returnPct:-5.0288,maxObservedDrawdownPct:5.03,
      closedTrades:19,winRatePct:10.53,
      modeledClosedFeesUsd:137.78,comparable:false},
  },
})
describe('Crypto Lab cloud read/write boundaries',()=>{
  it('accepts a bounded paper summary without trading authority',()=>{
    const result=validateCloudSubmission(sample(),Date.parse(now))
    expect(result.payload.mode).toBe('PAPER_ONLY')
    expect(asCloudSnapshot(result.payload)?.runs).toBe(517)
  })
  it('rejects live mode, other strategy and sequence replay mismatch',()=>{
    const live=sample();live.payload.mode='LIVE'
    expect(()=>validateCloudSubmission(live,Date.parse(now))).toThrow()
    const changed=sample();changed.payload.strategy='other'
    expect(()=>validateCloudSubmission(changed,Date.parse(now))).toThrow()
    const replay=sample();replay.sequence=516
    expect(()=>validateCloudSubmission(replay,Date.parse(now))).toThrow()
  })
  it('rejects stale timestamps and falsified accounting',()=>{
    const stale=sample()
    expect(()=>validateCloudSubmission(stale,Date.parse(now)+48*3600_000)).toThrow()
    const bad=sample();bad.payload.pnlUsd=4000
    expect(()=>validateCloudSubmission(bad,Date.parse(now))).toThrow()
  })
  it('accepts a measured breakout reference and rejects incorrect trade levels',()=>{
    const candidate=sample()
    Object.assign(candidate.payload.agents['BTC/USD'], {breakoutWatchPrice:90000})
    Object.assign(candidate.payload.positions, {'BTC/USD':{symbol:'BTC/USD',id:'test',qty:1,openedAt:now,entryPrice:90000,stopPrice:89100,targetPrice:91800}})
    expect(()=>validateCloudSubmission(candidate,Date.parse(now))).not.toThrow()
    const bad=structuredClone(candidate)
    Object.assign(bad.payload.positions, {'BTC/USD':{...((bad.payload.positions as Record<string,object>)['BTC/USD']),stopPrice:91000}})
    expect(()=>validateCloudSubmission(bad,Date.parse(now))).toThrow('INVALID_PAPER_POSITION')
    Object.assign(candidate.payload.agents['BTC/USD'], {breakoutWatchPrice:0})
    expect(()=>validateCloudSubmission(candidate,Date.parse(now))).toThrow('INVALID_PAPER_AGENT')
  })
  it('rejects oversized history, unsupported symbols and untrusted hash',()=>{
    const oversized=sample()
    oversized.payload.equitySamples=Array.from({length:721},(_,i)=>({
      at:new Date(Date.parse(now)-720*3600_000+i*3600_000).toISOString(),
      equityUsd:10000,
    }))
    expect(()=>validateCloudSubmission(oversized,Date.parse(now))).toThrow()
    const badSymbols=sample()
    ;(badSymbols.payload.latestQuotes as Record<string,{bid:number;ask:number}>)['DOGE/USD']={bid:1,ask:1.1}
    expect(()=>validateCloudSubmission(badSymbols,Date.parse(now))).toThrow()
    const badHash=sample();badHash.payload.ledgerTip.hash='notsha'
    expect(()=>validateCloudSubmission(badHash,Date.parse(now))).toThrow()
  })
})
