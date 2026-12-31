import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {VIMELO_PROJECT_ID, isVimeloProject, buildVimeloHubView} from './hub.mjs'

const project={id:VIMELO_PROJECT_ID,slug:'vimelo',executionPaused:true}
const empty={prospects:0,discoveryCandidates:0,contacts:0,drafts:0,initialSendJobs:0,mailboxes:0,authenticatedMailboxes:0,enabledInitialPolicies:0,channelBindings:0}
const privateLinks={film:'https://synthetic-film.chatgpt.site/#intro-film',sales:'https://synthetic-sales.chatgpt.site/'}
const workspace={build:'/projects/vimelo/build',workflows:'/projects/vimelo/workflows',outputs:'/projects/vimelo/outputs'}
test('exact verified VIMELO project only; no private URLs for other owner or slug',()=>{
 assert.equal(isVimeloProject(project),true)
 assert.equal(isVimeloProject({...project,id:'fixture:vimelo'}),false)
 assert.equal(buildVimeloHubView({project,ownerVerified:false,counts:empty,workspace}),null)
 assert.equal(buildVimeloHubView({project:{...project,slug:'omnira-studio'},ownerVerified:true,counts:empty,workspace}),null)
 assert.equal(buildVimeloHubView({project:{...project,id:'unrelated'},ownerVerified:true,counts:empty,workspace}),null)
})
test('actual empty project renders no synthetic records or invented progress and own material links',()=>{
 const view=buildVimeloHubView({project,ownerVerified:true,counts:empty,workspace,privateLinks})
 assert.deepEqual(view.stats.map(k=>k.value),[0,0,0,0])
 assert.equal(view.mailbox.label,'Ingen inkopplad avsändare')
 assert.equal(view.sending.label,'Inga aktiverade utskickspolicyer')
 assert.equal(view.social.label,'Inga aktuella kanalposter')
 assert.equal(view.projectStop.label,'Pausat')
 assert.equal(view.material[0].href,'https://vimelo-studio-showroom-v10.fit-sugar-3619.chatgpt.site')
 assert.equal(view.material[1].href,privateLinks.film)
 assert.equal(view.material[2].href,privateLinks.sales)
 assert.ok(view.material[2].description.includes('syntetisk'))
 assert.ok(!JSON.stringify(view).includes('Fiktiva'))
 assert.ok(!JSON.stringify(view).includes('.example'))
})
test('failed and inconsistent reads are unknown rather than zero or configured',()=>{
 const view=buildVimeloHubView({project,ownerVerified:true,counts:{mailboxes:1,authenticatedMailboxes:null,enabledInitialPolicies:-1},workspace:{}})
 assert.ok(view.stats.every(x=>x.value===null))
 assert.equal(view.mailbox.label,'Status kan inte verifieras')
 assert.equal(view.sending.label,'Status kan inte verifieras')
 assert.equal(view.social.label,'Status kan inte verifieras')
 assert.ok(!view.workspace.some(x=>x.label.includes('Bygg')))
})
test('existing records are shown as actual counts, not approval of outreach; no unsupported links',()=>{
 const view=buildVimeloHubView({project:{...project,executionPaused:false},ownerVerified:true,counts:{...empty,contacts:4,prospects:2,drafts:3,initialSendJobs:1,mailboxes:1,authenticatedMailboxes:1,enabledInitialPolicies:1,channelBindings:2},workspace})
 assert.deepEqual(view.stats.map(k=>k.value),[2,0,4,3])
 assert.equal(view.mailbox.label,'Autentiserad anslutning registrerad')
 assert.equal(view.sending.label,'Aktiverade policyposter finns')
 assert.ok(view.sending.detail.includes('inte'))
 assert.equal(view.projectStop.label,'Projektstopp ej aktivt')
 assert.ok(view.workspace.some(x=>x.href==='/projects/vimelo/social'))
 assert.ok(view.workspace.every(x=>x.href.startsWith('/projects/vimelo/')))
 assert.ok(view.workspace.every(x=>!x.href.endsWith('/lead-finder')&&!x.href.endsWith('/communications')))
})
const load=(relative)=>readFileSync(new URL(relative,import.meta.url),'utf8')
test('server uses explicit owner gate before admin project-scoped count reads',()=>{
 const source=load('./hub-server.ts')
 const gate=source.indexOf(".eq('owner_id', user.id)")
 const db=source.indexOf('const db = createAdminClient()')
 assert.ok(gate>=0 && db>gate)
 assert.match(source,/isVimeloProject\(project\)/)
 assert.match(source,/\.select\('project_id', \{ head: true, count: 'exact' \}\)/)
 assert.match(source,/\.eq\('project_id', project\.id\)/)
 assert.doesNotMatch(source,/\.(insert|update|upsert|delete)\(/)
 assert.doesNotMatch(source,/makeFixturePreview|runVimeloSalesPilot/)
})
test('native vNext command center contains the owner-scoped overview only on VIMELO',()=>{
 const page=load('../../app/(platform)/projects/[slug]/page.tsx')
 const overview=load('../../components/platform/vnext/VimeloOverview.tsx')
 const css=load('../../components/platform/vnext/VimeloOverview.module.css')
 assert.match(page,/isVimeloProject\(project\)/)
 assert.match(page,/loadVimeloHub\(project, model\.links\)/)
 assert.match(page,/overview=\{view \? <VimeloOverview view=\{view\} \/> : undefined\}/)
 assert.doesNotMatch(overview,/makeFixturePreview|runVimeloSalesPilot|<form|<button|mailto:/)
 assert.match(overview,/rel="noopener noreferrer"/)
 assert.match(css,/--omnira-cyan-rgb/)
 assert.match(css,/--omnira-edge/)
})
test('private links require verified owner and valid server-supplied HTTPS Sites URLs',()=>{
 const missing=buildVimeloHubView({project,ownerVerified:true,counts:empty,workspace})
 assert.equal(missing.material[1].href,null)
 assert.equal(missing.material[2].href,null)
 for(const bad of ['javascript:alert(1)','http://synthetic-film.chatgpt.site/','https://synthetic-film.chatgpt.site.evil.example/','https://user:pass@synthetic-film.chatgpt.site/','https://synthetic-film.chatgpt.site:444/','https://chatgpt.site/','https://evil.example/']){
  const view=buildVimeloHubView({project,ownerVerified:true,privateLinks:{film:bad,sales:bad}})
  assert.equal(view.material[1].href,null,bad)
  assert.equal(view.material[2].href,null,bad)
 }
 assert.equal(buildVimeloHubView({project,ownerVerified:false,privateLinks}),null)
})
test('real private link addresses are injected only through server configuration',()=>{
 const pure=load('./hub.mjs'), server=load('./hub-server.ts')
 assert.doesNotMatch(pure,/vimelo-studio-film-preview|vimelo-saljflode-test/)
 assert.match(server,/process\.env\.VIMELO_PRIVATE_FILM_URL/)
 assert.match(server,/process\.env\.VIMELO_PRIVATE_SALES_PREVIEW_URL/)
 assert.match(server,/const countClient = spec\.sessionScoped \? sessionDb as unknown as CountDb : db/)
 for(const table of ['website_prospects','sales_mailbox_connections']) assert.match(server,new RegExp(`table:'${table}'.*sessionScoped:true`))
 for(const table of ['sales_initial_send_jobs','sales_initial_send_policies']) assert.match(server,new RegExp(`table:'${table}'.*ownerScoped:true`))
 assert.match(server,/if \(spec\.ownerScoped\) q = q\.eq\('owner_id', user\.id\)/)
})

test('chart inventory uses a common scale for real counts without inventing conversion',()=>{
 const view=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,prospects:4,discoveryCandidates:8,contacts:null,drafts:2}})
 assert.equal(view.charts.inventory.state,'partial')
 assert.deepEqual(view.charts.inventory.rows.map(row=>[row.value,row.percent]),[[4,50],[8,100],[null,null],[2,25]])
 const noActivity=buildVimeloHubView({project,ownerVerified:true,counts:empty}).charts.inventory
 assert.equal(noActivity.state,'empty')
 assert.ok(noActivity.rows.every(row=>row.percent===0))
 const unreadable=buildVimeloHubView({project,ownerVerified:true,counts:{}}).charts.inventory
 assert.equal(unreadable.state,'unknown')
 assert.ok(unreadable.rows.every(row=>row.percent===null))
})

test('verified candidate status only measures promotion to CRM, not won sales',()=>{
 const charts=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,discoveryCandidates:8,candidatesReview:3,candidatesPromoted:2,candidatesExcluded:3}}).charts
 assert.equal(charts.discovery.state,'ready')
 assert.equal(charts.discovery.total,8)
 assert.deepEqual(charts.discovery.rows.map(row=>[row.value,row.percent]),[[3,37.5],[2,25],[3,37.5]])
 assert.equal(charts.promotionPercent,25)
 assert.equal(charts.salesConversionPercent,null)
 const zero=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,candidatesReview:0,candidatesPromoted:0,candidatesExcluded:0}}).charts
 assert.equal(zero.discovery.state,'empty')
 assert.equal(zero.promotionPercent,null)
})

test('status chart suppresses shares and promotion when reads are missing or inconsistent',()=>{
 for (const counts of [
  {...empty,discoveryCandidates:4,candidatesReview:1,candidatesPromoted:null,candidatesExcluded:1},
  {...empty,discoveryCandidates:4,candidatesReview:1,candidatesPromoted:3,candidatesExcluded:1},
  {...empty,discoveryCandidates:null,candidatesReview:0,candidatesPromoted:0,candidatesExcluded:0},
 ]) {
  const chart=buildVimeloHubView({project,ownerVerified:true,counts}).charts
  assert.equal(chart.discovery.state,'unknown')
  assert.equal(chart.promotionPercent,null)
  assert.ok(chart.discovery.rows.every(row=>row.percent===null))
 }
})

test('send states use verified counts, distinguish uncertainty, and never imply delivery or sales',()=>{
 const chart=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,initialSendJobs:10,sendsPending:2,sendsAccepted:5,sendsUncertain:1,sendsClosed:2}}).charts.sending
 assert.equal(chart.state,'ready')
 assert.deepEqual(chart.rows.map(row=>[row.value,row.percent]),[[2,20],[5,50],[1,10],[2,20]])
 assert.match(chart.rows[0].label,/Registrerat som/)
 assert.ok(chart.rows[1].label.includes('SMTP'))
 assert.ok(chart.rows[2].label.includes('Okänt'))
 const missing=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,initialSendJobs:10,sendsPending:2,sendsAccepted:5,sendsUncertain:null,sendsClosed:2}}).charts.sending
 assert.equal(missing.state,'unknown')
 assert.ok(missing.rows.every(row=>row.percent===null))
})

test('native cover is only added to VIMELO and visual charts retain read-only semantics',()=>{
 const cover=load('../atlas/project-command-cover.ts')
 const overview=load('../../components/platform/vnext/VimeloOverview.tsx')
 const css=load('../../components/platform/vnext/ProjectCommandCenter.module.css')
 assert.match(cover,/vimelo:\s*\{[^}]*image:\s*'\/project-covers\/vimelo-studio-v1\.svg'/s)
 assert.match(css,/data-project-cover='studio'/)
 assert.match(overview,/view\.charts\.inventory/)
 assert.match(overview,/view\.charts\.discovery/)
 assert.match(overview,/view\.charts\.sending/)
 assert.match(overview,/Kundkonvertering/)
 assert.match(overview,/inte en livekö/)
 assert.match(overview,/Siffrorna läses separat/)
 assert.doesNotMatch(overview,/<form|<button|mailto:/)
 const svg=load('../../public/project-covers/vimelo-studio-v1.svg')
 assert.match(svg,/<svg/)
 assert.doesNotMatch(svg,/<script|<image\b|href="https?:/)
})

test('new status counts use exact project and owner-scoped head-only reads',()=>{
 const source=load('./hub-server.ts')
 for (const key of ['candidatesReview','candidatesPromoted','candidatesExcluded']) assert.match(source,new RegExp("key:'"+key+"',table:'sales_discovery_candidates'"))
 for (const key of ['sendsPending','sendsAccepted','sendsUncertain','sendsClosed']) assert.match(source,new RegExp("key:'"+key+"',table:'sales_initial_send_jobs',ownerScoped:true"))
 assert.match(source,/filter:q=>q\.in\('status',\['queued','claimed','dispatching'\]\)/)
 assert.match(source,/filter:q=>q\.eq\('status','smtp_accepted'\)/)
 assert.match(source,/filter:q=>q\.eq\('status','delivery_unknown'\)/)
})


test('draft revisions and send jobs are separate record counts, not businesses contacted',()=>{
 const draftOnly=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,contacts:1,drafts:2,sendsPending:0,sendsAccepted:0,sendsUncertain:0,sendsClosed:0}}).charts
 assert.equal(draftOnly.inventory.rows[3].value,2)
 assert.equal(draftOnly.inventory.rows[3].label,'Mejlutkastrevisioner')
 assert.equal(draftOnly.sending.state,'empty')
 assert.equal(draftOnly.salesConversionPercent,null)
 const twoJobsOneContact=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,contacts:1,drafts:2,initialSendJobs:2,sendsPending:0,sendsAccepted:2,sendsUncertain:0,sendsClosed:0}}).charts
 assert.equal(twoJobsOneContact.sending.total,2)
 assert.equal(twoJobsOneContact.inventory.rows[2].value,1)
 assert.equal(twoJobsOneContact.salesConversionPercent,null)
 const unavailable=buildVimeloHubView({project,ownerVerified:true,counts:{...empty,initialSendJobs:null,sendsPending:0,sendsAccepted:0,sendsUncertain:0,sendsClosed:0}}).charts
 assert.equal(unavailable.sending.state,'unknown')
 assert.ok(unavailable.sending.rows.every(row=>row.percent===null))
})
