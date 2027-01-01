// Synthetic browser-rendering and control-flow QA. No live app, customer rows or external calls.
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {parseWeeklyAction,parseWeeklyView} from '../../../apps/web/lib/vimelo-sales/weekly-leads.mjs'
const output='D:/Projekt/Omnira/Utprovning/vimelo-weekly-leads-20270101-visual'
await fs.mkdir(output,{recursive:true})
const bundle=await build({stdin:{contents:`
import React from 'react'; import {createRoot} from 'react-dom/client'
import {VimeloWeeklyLeads} from './apps/web/components/platform/vnext/VimeloWeeklyLeads'
const root=createRoot(document.getElementById('root'))
window.refreshFixture=async()=>{const r=await fetch('/fixture-state'+location.search);root.render(<VimeloWeeklyLeads result={await r.json()}/>)}
window.refreshFixture()`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',platform:'browser',format:'iife',outdir:'fixture-bundle',write:false,tsconfig:'apps/web/tsconfig.json',loader:{'.module.css':'local-css'},plugins:[{name:'fixture-router',setup(b){b.onResolve({filter:/^next\/navigation$/},()=>({path:'fixture-router',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function useRouter(){return {refresh(){window.refreshFixture()}}}',loader:'js'}))}}]})
const javascript=bundle.outputFiles.find(f=>f.path.endsWith('.js')).contents
const css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).contents
const lead=(n,org,name,week='2026-12-28',done=false)=>({id:'11111111-2222-4333-8444-'+String(n).padStart(12,'0'),weekStart:week,slot:n===4?1:n===5?2:n,version:done?2:1,companyName:name,orgnr:org,websiteUrl:'https://fixture-company-'+n+'.se/',sourceUrl:'https://fixture-source-'+n+'.se/company',industry:'fordon',observation:'Syntetisk lokal testpost för en verklighetstrogen layout.',legalEntityConfirmed:true,sourceKind:'owner_reviewed_public_source',createdAt:'2026-12-28T12:00:00Z',reviewedAt:done?'2026-12-29T10:00:00Z':null,status:'planned',nextAction:'Granska hemsidan',assignee:'unassigned'})
let current=[lead(1,'5599990008','Fiktivt bolag A AB'),lead(2,'5599990016','Fiktivt bolag B AB')],carryover=[lead(4,'5599990032','Fiktivt äldre bolag AB','2026-12-21')],history=[lead(5,'5599990040','Fiktivt genomgånget bolag AB','2026-12-21',true)]
const events=new Map([...current,...carryover,...history].map(l=>[l.id,[{version:1,occurredAt:l.createdAt,actorRole:'owner',kind:'added',status:l.status,reviewed:false,note:'',nextAction:l.nextAction,assignee:l.assignee}]]));const requests=[]
const fixtureState=()=>({weekStart:'2026-12-28',current,carryover,history,carryoverCount:carryover.length})
assert.ok(parseWeeklyView(fixtureState()))
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--omnira-edge:rgba(74,114,139,.4);--omnira-cyan-rgb:66 202 225;--omnira-cyan-soft-rgb:166 239 248;--omnira-text-2:#b5c7d7;--omnira-text-3:#8ea7bc;--foreground:210 40% 96%;color-scheme:dark;font-family:Arial,sans-serif}*{box-sizing:border-box}body{margin:0;padding:16px;background:#07101f}button,input,textarea,select{font:inherit}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>'
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1')
 const json=(status,obj)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(obj))}
 if(u.pathname==='/fixture.js'){res.writeHead(200,{'content-type':'application/javascript'});return res.end(javascript)}
 if(u.pathname==='/fixture.css'){res.writeHead(200,{'content-type':'text/css'});return res.end(css)}
 if(u.pathname==='/fixture-state'){const mode=u.searchParams.get('mode');return json(200,mode==='disabled'?{state:'disabled'}:mode==='unavailable'?{state:'unavailable'}:{state:'ready',view:fixtureState()})}
 if(u.pathname==='/api/vimelo/weekly-leads/history'){
  const id=u.searchParams.get('id');return json(200,{leadId:id,events:events.get(id)??[],nextBefore:null})
 }
 if(req.method==='POST'&&u.pathname==='/api/vimelo/weekly-leads'){
  let raw='';for await(const chunk of req)raw+=chunk;
  const action=parseWeeklyAction(JSON.parse(raw));if(!action)return json(422,{status:'invalid'});requests.push(action)
  if(action.action==='add'){
   const l={...lead(3,'5599990024',action.lead.companyName),...action.lead}
   current.push(l);events.set(l.id,[{version:1,occurredAt:l.createdAt,actorRole:'owner',kind:'added',status:l.status,reviewed:false,note:'',nextAction:l.nextAction,assignee:l.assignee}]);return json(201,{status:'added'})
  }
  const l=[...current,...carryover,...history].find(l=>l.id===action.id);if(!l||l.version!==action.expectedVersion)return json(409,{status:'conflict'})
  l.version++;let kind,note=''
  if(action.action==='progress'){l.status=action.status;l.nextAction=action.nextAction;l.assignee=action.assignee;kind='progress';note=action.note}
  else {l.reviewedAt=action.reviewed?'2027-01-01T10:00:00Z':null;kind=action.reviewed?'review':'reopen'}
  events.get(l.id).unshift({version:l.version,occurredAt:'2027-01-01T10:00:00Z',actorRole:'owner',kind,status:l.status,reviewed:l.reviewedAt!==null,note,nextAction:l.nextAction,assignee:l.assignee})
  return json(200,{status:'saved'})
 }
 res.writeHead(200,{'content-type':'text/html'});res.end(html)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[],external=[]
page.on('pageerror',e=>errors.push(String(e)));page.on('request',req=>{if(!req.url().startsWith(origin))external.push(req.url())})
try{
 await page.goto(origin)
 await page.getByRole('heading',{name:'Veckans fem företag'}).waitFor()
 const card=()=>page.getByRole('heading',{name:'Fiktivt bolag A AB'}).locator('..')
 await card().getByText('Dokumentera ett steg',{exact:true}).click()
 await card().getByLabel('Arbetssteg',{exact:true}).selectOption('research')
 await card().getByLabel('Ansvarig',{exact:true}).selectOption('owner')
 await card().getByLabel('Vad hände?*',{exact:true}).fill('Fiktiv verifierad observation')
 await card().getByLabel('Nästa åtgärd',{exact:true}).fill('Granska nästa demo')
 await card().getByRole('button',{name:'Spara arbetssteget'}).click()
 await card().locator('dd').getByText('Granska nästa demo',{exact:true}).waitFor()
 assert.equal(requests[0].action,'progress');assert.equal(requests[0].assignee,'owner')
 await card().getByText('Aktivitetslogg',{exact:true}).click()
 await card().getByText('Fiktiv verifierad observation',{exact:true}).waitFor()
 await card().getByRole('button',{name:'✓ Markera genomgånget'}).click()
 await card().getByRole('button',{name:'Återöppna genomgång'}).waitFor()
 assert.equal(requests[1].reviewed,true)
 await card().getByRole('button',{name:'Återöppna genomgång'}).click()
 await card().getByRole('button',{name:'✓ Markera genomgånget'}).waitFor()
 assert.equal(requests[2].reviewed,false)
 await page.getByText('Lägg till ett källgranskat företag',{exact:true}).click()
 await page.getByLabel('Bolagsnamn (AB)*',{exact:true}).fill('Fiktivt bolag C AB')
 await page.getByLabel('Organisationsnummer*',{exact:true}).fill('559999-0024')
 await page.getByLabel('Offentlig källa (HTTPS)*',{exact:true}).fill('https://fixture-source-3.se/company')
 await page.getByLabel('Bransch*',{exact:true}).selectOption('fordon')
 await page.getByLabel('Vad ska vi gå igenom?*',{exact:true}).fill('Syntetisk lokal källkontroll')
 await page.getByLabel('Jag har kontrollerat att det är ett aktiebolag och att källan gäller detta företag.').check()
 await page.getByRole('button',{name:'Spara i veckans lista'}).click()
 await page.getByRole('heading',{name:'Fiktivt bolag C AB'}).waitFor()
 assert.equal(requests[3].action,'add')
 // visual QA at phone, compact phone, desktop
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:844});await page.waitForTimeout(100)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow at '+width)
  await page.screenshot({path:output+'/worklist-'+width+'.png',fullPage:true})
 }
 for(const mode of ['disabled','unavailable']){
  await page.goto(origin+'/?mode='+mode)
  await page.getByRole('heading',{name:mode==='disabled'?'Veckoregistret är inte aktiverat':'Veckoregistret kunde inte läsas'}).waitFor()
  assert.equal(await page.getByText('Fiktivt bolag A AB',{exact:true}).count(),0)
  assert.equal(await page.getByRole('button',{name:'Spara i veckans lista'}).count(),0)
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[])
 console.log(JSON.stringify({pass:true,uiActions:requests.map(x=>x.action),responsiveWidths:[320,390,1440],disabledUnavailable:true,external:0,pageErrors:0}))
}finally{await browser.close();await new Promise(r=>server.close(r))}
