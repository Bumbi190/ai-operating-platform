// Shared by the server, offline exporter and tests. No network or execution code.
const names={trend:'Trend Following',mean:'Mean Reversion',breakout:'Breakout',momentum:'Momentum',vwap:'VWAP + EMA9',sweep:'Liquidity Sweep'};
const fields=(x,keys)=>x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k));
const number=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const int=(n,min,max)=>Number.isSafeInteger(n)&&number(n,min,max);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
function check(condition){if(!condition)throw Error('INVALID_RESEARCH_SNAPSHOT');}
function fill(f,asOf){check(fields(f,['quantity','priceUsd','feeUsd','at'])&&number(f.quantity,0.000000001,1000)&&number(f.priceUsd,.000001,100000000)&&number(f.feeUsd,0,10000)&&iso(f.at)&&Date.parse(f.at)<=asOf);return Date.parse(f.at);}
export function validateResearchSnapshot(x,now=Date.now(),requireFresh=false){
 check(fields(x,['schemaVersion','mode','phase','asOf','stale','strategies','openCount','closedOOS','formalForwardClosed','profitabilityVerified','forge','source']));
 check(x.schemaVersion===1&&x.mode==='PAPER_ONLY'&&x.phase==='INTERIM_OOS'&&iso(x.asOf)&&typeof x.stale==='boolean'&&x.formalForwardClosed===0&&x.profitabilityVerified===false);
 const asOf=Date.parse(x.asOf);check(asOf>0&&asOf<=now+60000&&(!requireFresh||(!x.stale&&!researchIsStale(x,now))));
 check(fields(x.source,['iteration','sha256'])&&(x.source.iteration==='ledger-'+asOf?fields(x.source.sha256,Object.keys(names)):/^iteration-\d{1,8}-(?:observed-continuity|current-observed)$/.test(x.source.iteration)&&fields(x.source.sha256,x.source.iteration.endsWith('-current-observed')?['summary.json','hourly-diagnostic.json','15m-audit.json']:['gate-snapshot.json','oos.json','15m-audit.json']))&&Object.values(x.source.sha256).every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)));
 check(fields(x.forge,['status','observedQuoteFills'])&&x.forge.status==='RESEARCH_ONLY'&&(x.source.iteration.startsWith('ledger-')?x.forge.observedQuoteFills===null:int(x.forge.observedQuoteFills,0,100000)));
 check(Array.isArray(x.strategies)&&x.strategies.length===6&&new Set(x.strategies.map(s=>s.id)).size===6);
 let opens=0,closes=0;
 for(const s of x.strategies){
  check(fields(s,['id','name','frequency','equityUsd','returnPct','closedOOS','formalForwardClosed','profitFactor','drawdownPct','openPosition','closedTrades'])&&Object.hasOwn(names,s.id)&&s.name===names[s.id]&&s.frequency===(['vwap','sweep'].includes(s.id)?'15m':'1h')&&number(s.equityUsd,0,1000000)&&number(s.returnPct,-100,9900)&&Math.abs(s.equityUsd/100-100-s.returnPct)<.00001&&int(s.closedOOS,0,200)&&s.formalForwardClosed===0&&(s.profitFactor===null||number(s.profitFactor,0,1000000))&&number(s.drawdownPct,0,100)&&Array.isArray(s.closedTrades)&&s.closedTrades.length===s.closedOOS);
  let prev=0;
  for(const t of s.closedTrades){check(fields(t,['entry','exit','pnlUsd'])&&number(t.pnlUsd,-1000000,1000000));const a=fill(t.entry,asOf),b=fill(t.exit,asOf);check(a>prev&&b>a&&Math.abs(t.entry.quantity-t.exit.quantity)<1e-8);prev=b;}
  if(s.openPosition!==null){const p=s.openPosition;check(fields(p,['quantity','priceUsd','feeUsd','at','side','markPriceUsd','unrealizedPnlUsd','stopPriceUsd'])&&p.side==='LONG'&&p.markPriceUsd===null&&p.unrealizedPnlUsd===null&&p.stopPriceUsd===null);check(fill({quantity:p.quantity,priceUsd:p.priceUsd,feeUsd:p.feeUsd,at:p.at},asOf)>prev);opens++;}
  closes+=s.closedOOS;
 }
 check(int(x.openCount,0,6)&&x.openCount===opens&&int(x.closedOOS,0,200)&&x.closedOOS===closes);
 return x;
}
export function researchIsStale(x,now=Date.now()){return now-Date.parse(x.asOf)>(x.source?.iteration?.startsWith('ledger-')?40:150)*60000;}
