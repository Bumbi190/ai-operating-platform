// Read-only historical research; Coinbase Exchange PUBLIC candles. This module
// is never imported by the hourly production paper runner.
import {mkdir, writeFile, readFile} from 'node:fs/promises'
import path from 'node:path'
import {STATE_DIR} from '../config.mjs'

const HOUR=3_600_000
export const RESEARCH_DIR=path.join(STATE_DIR,'research')
export const HISTORY_PATH=path.join(RESEARCH_DIR,'coinbase-120d-h1.json')
export const PAIRS=Object.freeze([{symbol:'BTC/USD',id:'BTC-USD'},{symbol:'ETH/USD',id:'ETH-USD'}])

const wait=(ms)=>new Promise(resolve=>setTimeout(resolve,ms))

export function parseCoinbase(rows, endExclusive){
  if(!Array.isArray(rows))throw new Error('RESEARCH_INVALID_RESPONSE')
  const result=[]
  for(const r of rows){
    if(!Array.isArray(r)||r.length<6)throw new Error('RESEARCH_INVALID_ROW')
    const [start,low,high,open,close,volume]=r.map(Number)
    if(!Number.isSafeInteger(start)||start%3600!==0 ||
      ![low,high,open,close,volume].every(Number.isFinite)||
      low<=0||high<=0||open<=0||close<=0||volume<0||
      high<Math.max(open,close)||low>Math.min(open,close))throw new Error('RESEARCH_BAD_OHLCV')
    if((start+3600)*1000>endExclusive)continue // never use an unfinished bar
    result.push({start,low,high,open,close,volume})
  }
  return result
}
async function getRange(pair, startMs, endMs, fetcher=fetch){
  const u=new URL('https://api.exchange.coinbase.com/products/'+pair.id+'/candles')
  u.searchParams.set('granularity','3600')
  u.searchParams.set('start',new Date(startMs).toISOString())
  u.searchParams.set('end',new Date(endMs).toISOString())
  const response=await fetcher(u,{signal:AbortSignal.timeout(20000),headers:{
    Accept:'application/json','User-Agent':'OmniraResearchPaperOnly/1.0'}})
  if(!response.ok)throw new Error('RESEARCH_HTTP_'+response.status)
  return parseCoinbase(await response.json(),endMs)
}
export async function collect({
  endExclusive=Math.floor(Date.now()/HOUR)*HOUR,
  days=120, fetcher=fetch, pauseMs=450,
}={}){
  const startMs=endExclusive-days*24*HOUR
  if(days<60||days>160)throw new Error('RESEARCH_RANGE_OUT_OF_BOUNDS')
  const assets={}
  for(const pair of PAIRS){
    const map=new Map()
    for(let start=startMs;start<endExclusive;start+=239*HOUR){
      const end=Math.min(endExclusive,start+239*HOUR)
      let candles
      for(let attempt=0;attempt<2;attempt++){
        try{candles=await getRange(pair,start,end,fetcher);break}
        catch(error){if(attempt===1)throw error;await wait(1500)}
      }
      for(const row of candles){
        if(row.start*1000>=startMs && row.start*1000<endExclusive)
          map.set(row.start,row)
      }
      if(pauseMs)await wait(pauseMs)
    }
    const rows=[...map.values()].sort((a,b)=>a.start-b.start)
    if(rows.length<days*24*0.98)throw new Error('RESEARCH_INCOMPLETE_'+pair.symbol)
    for(let i=1;i<rows.length;i++)
      if(rows[i].start!==rows[i-1].start+3600)throw new Error('RESEARCH_CANDLE_GAP_'+pair.symbol)
    assets[pair.symbol]=rows
  }
  const normalized={
    source:'Coinbase Exchange public historical candles',
    granularitySeconds:3600,
    daysRequested:days,
    retrievedAt:new Date().toISOString(),
    startInclusive:new Date(startMs).toISOString(),
    endExclusive:new Date(endExclusive).toISOString(),
    assets,
  }
  await mkdir(RESEARCH_DIR,{recursive:true})
  const tmp=HISTORY_PATH+'.tmp'
  await writeFile(tmp,JSON.stringify(normalized))
  const {rename}=await import('node:fs/promises')
  await rename(tmp,HISTORY_PATH)
  return normalized
}
export async function readHistory(){
  const data=JSON.parse(await readFile(HISTORY_PATH,'utf8'))
  if(data?.source!=='Coinbase Exchange public historical candles')throw new Error('RESEARCH_UNVERIFIED_SOURCE')
  for(const pair of PAIRS) {
    if(!Array.isArray(data.assets[pair.symbol])||data.assets[pair.symbol].length<1400)
      throw new Error('RESEARCH_HISTORY_INSUFFICIENT')
  }
  return data
}
if(process.argv[1] && import.meta.url === new URL('file:///'+process.argv[1].replace(/\\/g,'/')).href){
  collect().then(x=>console.log(JSON.stringify({source:x.source,
    start:x.startInclusive,end:x.endExclusive,counts:Object.fromEntries(
      Object.entries(x.assets).map(([k,v])=>[k,v.length])),file:HISTORY_PATH},null,2)))
    .catch(e=>{console.error('RESEARCH_HISTORY_FAILED_CLOSED',e.message);process.exitCode=1})
}
