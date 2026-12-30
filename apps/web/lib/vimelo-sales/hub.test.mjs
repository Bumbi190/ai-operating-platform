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
