import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const names={trend:'Trend Following',mean:'Mean Reversion',breakout:'Breakout',momentum:'Momentum',vwap:'VWAP + EMA9',sweep:'Liquidity Sweep'};
const finite=(x)=>typeof x==='number'&&Number.isFinite(x);
const iso=x=>new Date(x).toISOString();
export function normalize(g,h,m,now=Date.now()){
 assert([g,h,m].every(x=>x?.mode==='PAPER_ONLY'&&Number.isSafeInteger(x.asOf)&&x.asOf===g.asOf),'source mode/cutoff mismatch');
 assert(g.classification==='INTERIM_DIAGNOSTIC_NOT_PROFITABILITY_GATE'&&h.phase==='oos'&&g.eligible===false,'wrong phase');
 assert(g.asOf<=now+60000&&g.asOf>0,'invalid time');
 assert(g.rows.length===6&&new Set(g.rows.map(x=>x.name)).size===6,'strategy count');
 const strategies=g.rows.map(r=>{
  assert(Object.hasOwn(names,r.name)&&typeof r.open==='boolean'&&finite(r.equity)&&r.equity>=0&&finite(r.netPct)&&Math.abs(r.equity/100-100-r.netPct)<.00001&&Number.isSafeInteger(r.closedOOS)&&r.closedOOS>=0&&r.formalForwardClosed===0&&r.eligible===false,'bad strategy');
  const src=r.frequency==='1h'?h.candidates[r.name]:m.candidates[r.name];
  assert(src&&Array.isArray(src.fills)&&src.fills.length<=2500,'fill source');
  const expectedEq=r.frequency==='1h'?src.metrics.equity:src.equity;
  assert(expectedEq===r.equity,'equity mismatch');
  let open=null;const closed=[];
  for(const f of src.fills){
   assert((f.side==='BUY'||f.side==='SELL')&&finite(f.qty)&&f.qty>0&&finite(f.price)&&f.price>0&&finite(f.fee)&&f.fee>=0&&Number.isSafeInteger(f.quoteAt)&&f.quoteAt<=g.asOf&&f.quoteAt>0,'invalid fill');
   const fill={quantity:f.qty,priceUsd:f.price,feeUsd:f.fee,at:iso(f.quoteAt)};
   if(f.side==='BUY'){assert(!open,'duplicate entry');open=fill;}
   else {assert(open&&Math.abs(open.quantity-f.qty)<1e-8&&finite(f.pnl)&&f.quoteAt>Date.parse(open.at),'unmatched exit');closed.push({entry:open,exit:fill,pnlUsd:f.pnl});open=null;}
  }
  assert(Boolean(open)===r.open&&closed.length===r.closedOOS,'position/close mismatch');
  return {id:r.name,name:names[r.name],frequency:r.frequency,equityUsd:r.equity,returnPct:r.netPct,closedOOS:r.closedOOS,formalForwardClosed:0,profitFactor:r.profitFactor,drawdownPct:r.drawdownPct,openPosition:open?{...open,side:'LONG',markPriceUsd:null,unrealizedPnlUsd:null,stopPriceUsd:null}:null,closedTrades:closed};
 });
 assert(strategies.reduce((n,r)=>n+r.closedOOS,0)===g.totalObservedOOSCloses,'total mismatch');
 return {schemaVersion:1,mode:'PAPER_ONLY',phase:'INTERIM_OOS',asOf:iso(g.asOf),stale:now-g.asOf>150*60000,strategies,openCount:strategies.filter(s=>s.openPosition).length,closedOOS:g.totalObservedOOSCloses,formalForwardClosed:0,profitabilityVerified:false,forge:{status:'RESEARCH_ONLY',observedQuoteFills:g.forge.observedQuoteFills}};
}
export function readSnapshot(root,now=Date.now()){
 const candidates=readdirSync(root,{withFileTypes:true}).filter(x=>x.isDirectory()&&/^iteration-\d+-(?:observed-continuity|current-observed)$/.test(x.name)).sort((a,b)=>Number(b.name.split('-')[1])-Number(a.name.split('-')[1]));
 assert(candidates.length,'no reports available');
 // Do not fall back silently if newest evidence is only partially written.
 const folder=join(root,candidates[0].name), current=candidates[0].name.endsWith('-current-observed'), files=current?['summary.json','hourly-diagnostic.json','15m-audit.json']:['gate-snapshot.json','oos.json','15m-audit.json'];
 const buffers=files.map(f=>readFileSync(join(folder,f)));
 const parsed=buffers.map(b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/,'')));
 if(current){
  const g=parsed[0];
  assert(g.formalForwardCloses===0&&g.rows.every(r=>r.eligible===false)&&g.forge.scoreEligible===false&&g.forge.actualFills===0&&g.forge.formalForwardCloses===0,'unexpected evaluation phase');
  parsed[0]={...g,eligible:false,rows:g.rows.map(r=>({...r,name:r.id,equity:r.equityUsd,frequency:['sweep','vwap'].includes(r.id)?'15m':'1h'})),forge:{observedQuoteFills:g.forge.actualFills}};
 }
 const out=normalize(...parsed,now);
 if(current)assert(out.openCount===parsed[0].openCount,'open count mismatch');out.source={iteration:candidates[0].name,sha256:Object.fromEntries(files.map((f,i)=>[f,createHash('sha256').update(buffers[i]).digest('hex')]))};
 return out;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2];assert(root,'research directory required');
 console.log(JSON.stringify(readSnapshot(root),null,2));
}
