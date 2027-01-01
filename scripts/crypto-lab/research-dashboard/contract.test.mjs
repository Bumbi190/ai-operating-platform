import test from 'node:test';
import assert from 'node:assert/strict';
import {readSnapshot} from './snapshot.mjs';
import {validateResearchSnapshot,researchIsStale} from '../../../apps/web/lib/crypto-lab/research-contract.mjs';
const time=1797342882243;
const fill=(at,priceUsd=100)=>({quantity:1,priceUsd,feeUsd:1,at:new Date(at).toISOString()});
const sample=()=>{
 const ids=['trend','mean','breakout','momentum','vwap','sweep'];
 const names=['Trend Following','Mean Reversion','Breakout','Momentum','VWAP + EMA9','Liquidity Sweep'];
 const strategies=ids.map((id,i)=>({id,name:names[i],frequency:i<4?'1h':'15m',equityUsd:9990,returnPct:-0.1,closedOOS:i===0?1:0,formalForwardClosed:0,profitFactor:null,drawdownPct:0.1,openPosition:i===1?{...fill(time-1000),side:'LONG',markPriceUsd:null,unrealizedPnlUsd:null,stopPriceUsd:null}:null,closedTrades:i===0?[{entry:fill(time-3000),exit:fill(time-2000,91),pnlUsd:-11}]:[]}));
 return {schemaVersion:1,mode:'PAPER_ONLY',phase:'INTERIM_OOS',asOf:new Date(time).toISOString(),stale:false,strategies,openCount:1,closedOOS:1,formalForwardClosed:0,profitabilityVerified:false,forge:{status:'RESEARCH_ONLY',observedQuoteFills:0},source:{iteration:'iteration-1-observed-continuity',sha256:{'gate-snapshot.json':'a'.repeat(64),'oos.json':'b'.repeat(64),'15m-audit.json':'c'.repeat(64)}}};
};
test('synthetic six-account contract round trip',()=>assert.equal(validateResearchSnapshot(JSON.parse(JSON.stringify(sample())),time,true).strategies.length,6));
for(const [name,mutate] of [
 ['live mode',p=>p.mode='LIVE'],['extra order',p=>p.order={side:'BUY'}],['fake profit',p=>p.profitabilityVerified=true],['fake open',p=>p.openCount=3],['fake closed',p=>p.closedOOS=20],['foreign strategy',p=>p.strategies[0].id='other'],['duplicate strategy',p=>p.strategies[0]=p.strategies[1]],['bad hash',p=>p.source.sha256['oos.json']='no'],['private extra data',p=>p.strategies[0].token='secret'],['manufactured mark',p=>p.strategies.find(s=>s.openPosition).openPosition.markPriceUsd=123],['bad equity',p=>p.strategies[0].equityUsd=0],['future entry',p=>p.strategies.find(s=>s.openPosition).openPosition.at='2030-01-01T00:00:00.000Z'],['stale claimed',p=>p.stale=true]
])test('rejects '+name,()=>{const p=sample();mutate(p);assert.throws(()=>validateResearchSnapshot(p,time,true));});
test('historical read allowed, current age recalculated, stale upload refused',()=>{const p=sample();assert(researchIsStale(p,time+151*60000));assert(validateResearchSnapshot(p,time+151*60000));assert.throws(()=>validateResearchSnapshot(p,time+151*60000,true));});
test('real local research export reconciles without writing', {skip:!process.env.OMNIRA_RESEARCH_REPORT_DIR},()=>{const p=readSnapshot(process.env.OMNIRA_RESEARCH_REPORT_DIR);assert.equal(validateResearchSnapshot(p).strategies.length,6);assert.equal(p.openCount,p.strategies.filter(s=>s.openPosition).length);assert.equal(p.closedOOS,p.strategies.reduce((n,s)=>n+s.closedTrades.length,0))});
test('current observation requires matching source names',()=>{const p=sample();p.source.iteration='iteration-458-current-observed';assert.throws(()=>validateResearchSnapshot(p));const hash='a'.repeat(64);p.source.sha256={'summary.json':hash,'hourly-diagnostic.json':hash,'15m-audit.json':hash};assert.equal(validateResearchSnapshot(p).source.iteration,p.source.iteration)});
test('ledger provenance binds cutoff, all six chains and shorter freshness',()=>{
 const p=sample();p.source={iteration:'ledger-'+time,sha256:Object.fromEntries(p.strategies.map(s=>[s.id,'b'.repeat(64)]))};p.forge.observedQuoteFills=null;
 assert.equal(validateResearchSnapshot(p,time,true),p);
 assert.equal(researchIsStale(p,time+41*60000),true);
 assert.throws(()=>validateResearchSnapshot(p,time+41*60000,true));
 delete p.source.sha256.mean;assert.throws(()=>validateResearchSnapshot(p,time,true));
});
