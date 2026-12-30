import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {normalize} from './snapshot.mjs'
const sha=x=>createHash('sha256').update(x).digest('hex')
const read=p=>JSON.parse(readFileSync(p,'utf8'))
export function ledgerSnapshot(root,now=Date.now()){
 const rows=[],hashes={},times=[],hourly={},quarter={}
 function add(name,records,hash,frequency){
  const last=records.at(-1),s=last.state
  const fills=records.map(r=>r.fill).filter(Boolean)
  assert.equal(fills.filter(f=>f.side==='SELL').length,s.closed)
  const src={fills,equity:s.equity,metrics:{equity:s.equity}}
  ;(frequency==='1h'?hourly:quarter)[name]=src
  hashes[name]=hash
  rows.push({name,frequency,equity:s.equity,netPct:s.equity/100-100,closedOOS:s.closed,formalForwardClosed:0,eligible:false,open:s.qty>0,profitFactor:s.lossUsd?s.winUsd/s.lossUsd:null,drawdownPct:s.maxDrawdown*100})
 }
 for(const [name,folder] of Object.entries({trend:'122-mean-reversion',mean:'122-mean-reversion',breakout:'123-breakout',momentum:'124-momentum'})){
  const dir=join(root,'iteration-'+folder,'phase-ledgers',name,'oos')
  let prev='0'.repeat(64),at=0,reg
  const records=readdirSync(dir).filter(n=>n.endsWith('.json')).sort().map((n,i)=>{
   const {hash,...r}=read(join(dir,n))
   reg??=r.registrationHash
   assert(r.phase==='oos'&&r.registrationHash===reg&&r.seq===i&&r.previousHash===prev&&hash===sha(JSON.stringify(r))&&r.at>at&&r.at<Date.UTC(2027,0,11))
   prev=hash;at=r.at;return r
  })
  times.push(at);add(name,records,prev,'1h')
 }
 const dir=join(root,'iteration-128-spot-15m-scored','oos')
 let prev=null,at=0
 const records=[]
 for(const n of readdirSync(dir).filter(n=>n.endsWith('.result.json')).sort()){
  const {hash,...r}=read(join(dir,n))
  assert(r.mode==='PAPER_ONLY'&&r.phase==='oos'&&r.previousHash===prev&&hash===sha(JSON.stringify(r))&&r.startHash===sha(readFileSync(join(dir,n.replace('.result.','.start.')))))
  if(r.error)continue
  assert(r.at>at&&r.at<Date.UTC(2027,0,12))
  prev=hash;at=r.at;records.push(r.results)
 }
 times.push(at)
 for(const name of ['vwap','sweep'])add(name,records.map(r=>r[name]),prev,'15m')
 const asOf=Math.max(...times),base={asOf,mode:'PAPER_ONLY'}
 assert(now-Math.min(...times)<90*60000&&now-at<40*60000,'ledger stale '+times.join(','))
 const out=normalize({...base,rows,classification:'INTERIM_DIAGNOSTIC_NOT_PROFITABILITY_GATE',eligible:false,totalObservedOOSCloses:rows.reduce((n,r)=>n+r.closedOOS,0),forge:{observedQuoteFills:null}},{...base,phase:'oos',candidates:hourly},{...base,candidates:quarter},now)
 out.source={iteration:'ledger-'+asOf,sha256:hashes}
 return out
}
