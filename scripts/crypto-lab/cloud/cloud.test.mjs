import test from 'node:test'
import assert from 'node:assert/strict'
import {createState,step} from '../engine.mjs'
import {serializePaperSnapshot} from './serialize.mjs'
import {syncOnce,validateEndpoint} from './sync.mjs'

const NOW=Date.parse('2026-11-13T16:05:00Z')
const lastStart=Math.floor(NOW/3_600_000)*3600-3600
function observation(symbol,base,change){
  const candles=Array.from({length:55},(_,i)=>{
    const close=base+i*change
    return {start:lastStart-(54-i)*3600,open:close-change,
      high:close+2,low:close-change-2,close,volume:100}
  })
  const price=candles.at(-1).close
  return {symbol,candles,
    quote:{ask:price*1.0002,bid:price,observedAt:NOW,spreadRate:0.0002},
    source:'TEST_ONLY'}
}
const original=step(createState(NOW),[
  observation('BTC/USD',30_000,200),
  observation('ETH/USD',2_000,40),
],NOW)
const token='a'.repeat(43)
const url='https://omniraos.se/api/crypto-lab/ingest'
test('read-only upload is bounded and retains integrity evidence',()=>{
  const payload=serializePaperSnapshot(original)
  assert.equal(payload.mode,'PAPER_ONLY')
  assert.equal(payload.strategy,'crypto-consensus-v1.0')
  assert.equal(payload.runs,original.runs)
  assert.equal(payload.closedTradesTotal,original.trades.length)
  assert.ok(payload.equitySamples.length<=720)
  assert.ok(Buffer.byteLength(JSON.stringify(payload))<90_001)
  assert.equal(payload.ledgerTip.hash,original.journal.at(-1).hash)
  assert.equal(payload.journal.at(-1).seq,original.journal.at(-1).seq)
  assert.ok(!JSON.stringify(payload).includes('SUPABASE_SERVICE_ROLE_KEY'))
})
test('exports observed breakout reference without exporting the full agent evidence',()=>{
  const payload=serializePaperSnapshot(original)
  const breakout=original.agents['BTC/USD'].agents.find(a=>a.name==='Breakout Agent')
  assert.equal(payload.agents['BTC/USD'].breakoutWatchPrice,breakout.evidence.priorHigh)
  assert.ok(payload.agents['BTC/USD'].agents.every(agent=>!('evidence' in agent)))
})
test('tampered source journal cannot be uploaded',()=>{
  const modified=structuredClone(original)
  modified.journal[0].type='TAMPERED'
  assert.throws(()=>serializePaperSnapshot(modified),/HASH_MISMATCH/)
})
test('cloud writer accepts ONLY Omnira HTTPS / exact route',()=>{
  assert.equal(validateEndpoint(url),url)
  for(const bad of [
    'http://omniraos.se/api/crypto-lab/ingest',
    'https://evil.example/api/crypto-lab/ingest',
    'https://omniraos.se.evil.example/api/crypto-lab/ingest',
    'https://omniraos.se/api/trading/live',
    'https://omniraos.se/api/crypto-lab/ingest?token=leak',
    'https://user:pass@omniraos.se/api/crypto-lab/ingest',
  ])assert.throws(()=>validateEndpoint(bad),/UNTRUSTED/)
})
test('sync sends summary only with a mocked HTTPS request',async()=>{
  let calls=0
  const receipt=await syncOnce({state:original,token,endpoint:url,
    fetcher:async(dest,init)=>{
      calls++
      assert.equal(dest,url)
      assert.equal(init.redirect,'error')
      assert.equal(init.headers.Authorization,'Bearer '+token)
      const body=JSON.parse(init.body)
      assert.equal(body.sequence,original.runs)
      assert.equal(body.payload.closedTradesTotal,original.trades.length)
      assert.equal(body.payload.mode,'PAPER_ONLY')
      assert.ok(!('tradeInstruction' in body))
      return {status:200,json:async()=>({accepted:true,sequence:original.runs})}
    },
  })
  assert.equal(calls,1)
  assert.equal(receipt.accepted,true)
})
test('bad receipt and invalid token fail closed',async()=>{
  const bad={state:original,token,endpoint:url,
    fetcher:async()=>({status:200,json:async()=>({accepted:false,sequence:original.runs})})}
  await assert.rejects(syncOnce(bad),/RECEIPT_INVALID/)
  await assert.rejects(syncOnce({...bad,token:'abc'}),/INVALID_UPLOAD_TOKEN/)
  await assert.rejects(syncOnce({...bad,endpoint:'https://evil.example/api/crypto-lab/ingest'}),/UNTRUSTED/)
})
