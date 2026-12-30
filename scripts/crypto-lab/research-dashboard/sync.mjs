import {readFileSync} from 'node:fs';
import {readSnapshot} from './snapshot.mjs';
import {validateResearchSnapshot} from '../../../apps/web/lib/crypto-lab/research-contract.mjs';
const root=process.env.OMNIRA_RESEARCH_REPORT_DIR;
if(!root)throw Error('Missing explicitly configured read-only source directory');
import {ledgerSnapshot} from './ledger.mjs';
const snapshot=validateResearchSnapshot(process.env.OMNIRA_RESEARCH_LEDGERS==='1'?ledgerSnapshot(root):readSnapshot(root),Date.now(),true);
const body=JSON.stringify(snapshot);
if(Buffer.byteLength(body)>90000)throw Error('Snapshot exceeds size limit; no upload');
if(process.argv.includes('--dry-run')){
 console.log(JSON.stringify({mode:snapshot.mode,asOf:snapshot.asOf,openCount:snapshot.openCount,closedOOS:snapshot.closedOOS,bytes:Buffer.byteLength(body)}));
}else{
 if(!process.argv.includes('--upload'))throw Error('Explicit --upload required');
 const endpoint=process.env.OMNIRA_RESEARCH_SYNC_URL;
 if(endpoint!=='https://app.omniraos.se/api/crypto-lab/research-ingest')throw Error('Unapproved endpoint');
 const path=process.env.OMNIRA_RESEARCH_TOKEN_FILE;
 if(!path)throw Error('Missing dedicated research token file');
 const token=readFileSync(path,'utf8').trim();
 if(!/^[A-Za-z0-9_-]{43,96}$/.test(token))throw Error('Invalid research token');
 const response=await fetch(endpoint,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body,redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('Research upload not accepted: '+response.status);
 const result=await response.json();
 if(result.accepted!==true||result.asOf!==snapshot.asOf)throw Error('Unexpected receipt');
 console.log(JSON.stringify({accepted:true,asOf:snapshot.asOf}));
}
