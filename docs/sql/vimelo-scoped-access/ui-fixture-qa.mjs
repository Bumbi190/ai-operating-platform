// Synthetic browser component fixture. No live endpoint or real account.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
const bundle=await build({stdin:{contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {AccessForm} from './apps/web/app/vimelo-workspace/access-form';
import {VimeloWeeklyLeads} from './apps/web/components/platform/vnext/VimeloWeeklyLeads';
const root=createRoot(document.getElementById('root'));
window.refreshFixture=async()=>{const r=await fetch('/fixture-state');const d=await r.json();root.render(<><AccessForm enabled displayName={d.member?'Synthetic Guest':null} hasCookie={d.member}/>{d.member&&<VimeloWeeklyLeads result={{state:'ready',view:d.view}} guest canAssignGuest/>}</>)};
window.refreshFixture();
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',platform:'browser',format:'iife',outdir:'fixture-bundle',write:false,tsconfig:'apps/web/tsconfig.json',loader:{'.module.css':'local-css'},plugins:[{name:'fixture-router',setup(b){b.onResolve({filter:/^next\/navigation$/},()=>({path:'fixture-router',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function useRouter(){return {refresh(){window.refreshFixture()}}}',loader:'js'}))}}]});
const script=bundle.outputFiles.find(f=>f.path.endsWith('.js')).contents,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).contents;
const token='a'.repeat(43), id='11111111-2222-4333-8444-555555555555';
let lead={id,weekStart:'2026-12-28',slot:1,version:1,companyName:'Fiktivt bolag A AB',orgnr:'5599990008',websiteUrl:'https://fixture-company.se/',sourceUrl:'https://fixture-source.se/company',industry:'fordon',observation:'Syntetisk lokal testpost.',legalEntityConfirmed:true,sourceKind:'owner_reviewed_public_source',createdAt:'2026-12-28T12:00:00Z',reviewedAt:null,status:'planned',nextAction:'Granska hemsidan',assignee:'unassigned'};
let redeemed=false,events=[],requests=[];
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--omnira-edge:rgba(74,114,139,.4);--omnira-cyan-rgb:66 202 225;--omnira-cyan-soft-rgb:166 239 248;--omnira-text-2:#b5c7d7;--omnira-text-3:#8ea7bc;--foreground:210 40% 96%;color-scheme:dark;font-family:Arial,sans-serif}*{box-sizing:border-box}body{margin:0;padding:16px;background:#07101f}button,input,textarea,select{font:inherit}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>';
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1'),member=(req.headers.cookie??'').includes('fixture-member=1');
 const json=(status,obj,headers={})=>{res.writeHead(status,{'content-type':'application/json',...headers});res.end(JSON.stringify(obj))};
 if(u.pathname==='/fixture.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(script)}
 if(u.pathname==='/fixture.css'){res.writeHead(200,{'content-type':'text/css'});return res.end(css)}
 if(u.pathname==='/fixture-state')return json(200,{member,view:member?{weekStart:'2026-12-28',current:[lead],carryover:[],history:[],carryoverCount:0}:null})
 if(req.method==='POST'){
  let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);
  requests.push(u.pathname);
  if(u.pathname==='/api/vimelo-workspace/redeem'&&!redeemed&&body.token===token){redeemed=true;return json(200,{ok:true},{'Set-Cookie':'fixture-member=1; HttpOnly; SameSite=Strict; Path=/'})}
  if(u.pathname==='/api/vimelo-workspace/logout')return json(200,{ok:true},{'Set-Cookie':'fixture-member=; Max-Age=0; Path=/'})
  if(member&&u.pathname==='/api/vimelo-workspace/weekly-leads/history')return json(200,{leadId:id,events,nextBefore:null})
  if(member&&u.pathname==='/api/vimelo-workspace/weekly-leads'&&body.id===id&&body.expectedVersion===lead.version&&body.action==='progress'){
   lead={...lead,version:2,status:body.status,nextAction:body.nextAction,assignee:body.assignee};
   events=[{version:2,occurredAt:'2027-01-01T10:00:00Z',actorRole:'scoped_member',kind:'progress',status:body.status,reviewed:false,note:body.note,nextAction:body.nextAction,assignee:body.assignee}]
   return json(200,{status:'saved'})
  }
  return json(403,{error:'denied'})
 }
 res.writeHead(200,{'content-type':'text/html'});res.end(html)
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],external=[];
page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(!r.url().startsWith(origin))external.push(r.url())});
try{
 await page.goto(origin+'/vimelo-workspace#invite='+token);
 await page.getByRole('button',{name:'Öppna VIMELO'}).waitFor();
 assert.equal(page.url(),origin+'/vimelo-workspace');assert.equal(requests.length,0);
 await page.getByRole('button',{name:'Öppna VIMELO'}).click();
 await page.getByRole('heading',{name:'Välkommen, Synthetic Guest'}).waitFor();
 await page.reload();await page.getByRole('heading',{name:'Välkommen, Synthetic Guest'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Spara i veckans lista'}).count(),0);
 await page.getByText('Dokumentera ett steg',{exact:true}).click();
 await page.getByLabel('Arbetssteg',{exact:true}).selectOption('research');
 await page.getByLabel('Ansvarig',{exact:true}).selectOption('collaborator');
 await page.getByLabel('Vad hände?*',{exact:true}).fill('Fiktivt samarbete');
 await page.getByRole('button',{name:'Spara arbetssteget'}).click();
 await page.getByText('Samarbetspartner',{exact:true}).first().waitFor();
 await page.waitForFunction(()=>document.querySelector('dd')?.textContent?.length>0);
 await page.getByText('Aktivitetslogg',{exact:true}).click();
 await page.getByText('Fiktivt samarbete',{exact:true}).waitFor();
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
 await page.getByRole('button',{name:'Logga ut'}).click();
 await page.getByRole('heading',{name:'Din privata arbetsyta'}).waitFor();
 assert.equal(await page.getByText('Fiktivt bolag A AB',{exact:true}).count(),0);
 assert.deepEqual(requests,['/api/vimelo-workspace/redeem','/api/vimelo-workspace/weekly-leads','/api/vimelo-workspace/weekly-leads/history','/api/vimelo-workspace/logout']);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Guest browser fixture: fragment removed, explicit redemption, refresh, scoped progress/history, no add, logout, mobile/desktop, no external requests/errors passed')
}finally{await browser.close();await new Promise(r=>server.close(r))}
