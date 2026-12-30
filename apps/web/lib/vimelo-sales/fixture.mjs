import { identityDigests, runVimeloSalesPilot } from './pilot.mjs'

const defaultProject = Object.freeze({id:'fixture:vimelo',slug:'vimelo',executionPaused:false})
const roles = {
  identity_already_reserved:'Redan reserverad i gemensam spärrkontroll',
  suppressed_or_excluded:'Spärrad eller avregistrerad',
  company_role_review_required:'Företagsadress och rätt att kontakta måste granskas',
  no_approved_demo:'Ingen godkänd demo för branschen',
  weekly_cap:'Veckans fem granskningsplatser fyllda',
  history_review_required:'Kontakthistoriken måste granskas',
  wrong_project:'Tillhör inte detta projekt',
  not_synthetic:'Inte verifierad syntetisk testdata',
}
export function reasonText(reason){return roles[reason]??'Kräver granskning'}

/** A fixture, not a discovery-provider result. There are deliberately no real
 * company identities, real contacts or live campaign state in this file. */
export function makeFixturePreview(project=defaultProject, platformPaused=false) {
  function lead(i,name,industry,observation,extras={}) {
    return {
      id:'fixture:'+i,projectId:project.id,source:'synthetic-fixture',
      companyName:'Fiktiva '+name+' AB',companyKey:'fixture-company-'+i,
      companyType:'limited-company',recipientType:'company-role',
      email:'kontakt@vimelo-demo-'+i+'.example',websiteUrl:'https://vimelo-demo-'+i+'.example',
      industry,observation:'Fiktivt test: '+observation,
      history:'not_contacted',historyCoverage:'fixture-verified',confirmedForDraft:true,suppressed:false,excluded:false,
      ...extras
    }
  }
  const shared=lead(7,'Delade','restaurant','Simulerad tidigare reservation i en annan tillåten säljpipeline.')
  return runVimeloSalesPilot({
    project,platformPaused,weekKey:'2027-W01',
    sender:{email:'salj@vimelo.se',verification:'unverified-placeholder'},
    weekReservations:[],sharedBlockedIdentityDigests:identityDigests(shared),
    candidates:[
      lead(1,'Eldköket','restaurant','Den fiktiva menyn visar inte hur gästen kan välja rätt och lägga en demobeställning.'),
      lead(2,'Sten & Entré','bygg-och-hantverk','En interaktiv uppfartsdemo skulle kunna göra slutresultatet tydligare.'),
      lead(3,'Fasadglans','ytvard','Före- och efterbilder skulle kunna tydliggöra den tänkta fasadtvätten.'),
      lead(4,'Pizzahuset','restaurant','Den fiktiva menyn kan visas med en filmisk matupplevelse.'),
      lead(5,'Uppfart & Trädgård','bygg-och-hantverk','En visualisering från underarbete till färdig uppfart vore ett tydligt test.'),
      lead(6,'Trattorian','restaurant','Ett tydligare menyval vore ett test.',{}),
      shared,
      lead(8,'Spärrade','ytvard','Spärrtest.',{suppressed:true}),
      lead(9,'Enskilda','restaurant','Personlig kontakt måste granskas.',{companyType:'sole-proprietor',recipientType:'individual',email:'anna@vimelo-demo-9.example'}),
      lead(10,'Skönhet','skonhet-och-halsa','En relevant godkänd demo saknas i pilotens katalog.'),
    ],
  })
}

const escape = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function renderFixtureReview(result) {
  const panel=(name,n)=>'<section class="metric"><span>'+escape(name)+'</span><strong>'+escape(n)+'</strong></section>'
  const draftCards=result.reviewQueue.map(d=>'<article class="card"><div class="topline"><h3>'+escape(d.companyName)+'</h3><span class="pill">Väntar på granskning</span></div><p>Demo: <a href="'+escape(d.demo.url)+'" target="_blank" rel="noopener noreferrer">'+escape(d.demo.name)+'</a></p><details><summary>Öppna mejlutkast</summary><dl><dt>Testmottagare</dt><dd>'+escape(d.recipientPreview)+'</dd><dt>Avsändare (ej verifierad)</dt><dd>'+escape(d.sender.email)+'</dd><dt>Ämne</dt><dd>'+escape(d.draft.subject)+'</dd></dl><pre>'+escape(d.draft.body)+'</pre></details></article>').join('')
  const blocked=result.blocked.map(b=>'<li>Kandidat '+escape(b.position)+' – '+escape(reasonText(b.reason))+'</li>').join('')
  return '<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>VIMELO · Säljflöde i testläge</title><style>body{background:#121210;color:#eee8df;font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px}main{max-width:1000px;margin:auto}h1{font:clamp(2rem,4vw,3rem)/1.07 Georgia,serif;color:#f5e8d2;margin:.6rem 0}h2{font-size:1.35rem;margin-top:1.9rem}h3{margin:0;font-size:1.1rem}a{color:#ebc58a}p{color:#c8c0b5}header{border-bottom:1px solid #8a714055;padding:16px 0}.brand{letter-spacing:.18em;color:#d9af72;font-weight:700}.pill{font-size:.77rem;white-space:normal;color:#e7bc78;padding:5px 10px;background:#d2a86412;border-radius:20px;border:1px solid #d2a8644d}.badge{display:inline-block;background:#99774424;color:#f3cc89;border:1px solid #9a773c77;padding:8px 14px;border-radius:30px;font-weight:700}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.metric,.card,.panel{border:1px solid #8a71405c;border-radius:18px;padding:18px;background:linear-gradient(130deg,#25221d,#191917);box-shadow:0 10px 24px #0003}.metric strong{display:block;font:32px Georgia,serif;color:#e0bb7e}.metric span{color:#c4bcb0;font-size:14px}.card{margin:12px 0}.topline{display:flex;gap:12px;flex-wrap:wrap;justify-content:space-between;align-items:center}details{border-top:1px solid #8a714040;padding-top:12px}summary{cursor:pointer;color:#ecd1a3;font-weight:600;min-height:44px;display:flex;align-items:center}dl{font-size:14px;margin:12px 0}dd{margin:0 0 10px;overflow-wrap:anywhere}dt{color:#b4a58c}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.55 system-ui;background:#141411;border:1px solid #8a71403b;border-radius:12px;padding:14px}li{margin:7px 0}.fine{font-size:14px;color:#b9b0a4}@media(max-width:500px){body{padding:14px}.card,.panel,.metric{padding:14px}}</style></head><body><main><header><span class="brand">VIMELO · OMNIRA</span><h1>Från upptäckt till mejlutkast</h1><span class="badge">TESTLÄGE · INGEN SÄNDNING</span><p>Syntetiska företag, demomatchning och personlig text. Ingen riktig e-post, social publicering eller kontakt med företag sker här.</p></header><h2>Veckans pilot</h2><section class="grid">'+
  panel('Utkast för granskning',result.reviewQueue.length)+panel('Blockerade kandidater',result.blocked.length)+panel('Veckotak',result.week.limit)+panel('Riktiga utskick',result.realSends)+
  '</section><p class="fine">Testvecka '+escape(result.week.key)+' · '+escape(result.week.remaining)+' platser kvar. Separat VIMELO-test. Avsändaren är fortfarande en platsmarkör.</p>'+
  (result.status==='stopped'?'<section class="panel"><h2>Stoppad</h2><p>Global eller projektspecifik stoppstatus tillåter inte detta flöde.</p></section>':'<h2>Granskningskö</h2>'+draftCards+'<h2>Spärrkontroll</h2><section class="panel"><ul>'+blocked+'</ul><p class="fine">Endast skäl visas för spärrade kandidater. Andra projekts kontaktuppgifter visas aldrig.</p></section>')+
  '<h2>Innan verklig automation</h2><section class="panel"><p>Verifiera VIMELOs eget projekt, företagsavsändare och inkorg, uppgiftens källa och kontaktsätt, avregistreringar, projektöverskridande spärrkontroll och manuell godkännandeprocess. Testet skapar inga utskicksjobb.</p></section></main></body></html>'
}
