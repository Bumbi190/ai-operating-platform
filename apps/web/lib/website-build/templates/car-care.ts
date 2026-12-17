import type { PlanContent } from '../planning/types'
import type { WebsiteDraft } from '../types'
import { escapeHtml } from '../preview-runtime'
import { parseWebsiteVisualStyle } from '../planning/visual-style'
import { careRasters } from '../assets/bundled-rasters'

export function isCarCarePlan(plan: PlanContent) {
  return /bilvård|bilrekond|car detailing|biltvätt/i.test(plan.title + ' ' + plan.purpose)
    && /före.+efter|smutsig.+ren|biltransformation/i.test([plan.purpose, plan.architecture, ...plan.pages.map(p=>p.title), ...plan.features.map(f=>f.name)].join(' '))
}

const concepts = {
  editorial: ['Filmisk studio', 'Stor bilbild med scrollstyrd tvätt.', 'Fram med<br>lystern.'],
  visual: ['Före och efter', 'Jämför lacken i en bred bild med delad vy.', 'Se skillnaden.'],
  structured: ['Behandlingar', 'Tjänsteval bredvid en närbild av lacken.', 'Vad behöver<br>din bil?'],
} as const

export function carCareMockup(plan: PlanContent, key: keyof typeof concepts) {
  const [title, summary, headline] = concepts[key]
  const visual = plan.design.visual && parseWebsiteVisualStyle(plan.design.visual)
  const brand = escapeHtml(plan.title.slice(0,80))
  const photos = careRasters.map(r => `<img class="${r.name}" src="${r.id}" alt="${escapeHtml(r.alt)}">`).join('')
  const choices = [['before','Före'],['auto','Scrolla'],['after','Efter']].map(([id,label]) =>
    `<input type="radio" name="view" id="${id}" ${id==='auto'?'checked':''}><label for="${id}">${label}</label>`).join('')
  const services = [
    ['Handtvätt','Vägsmutsen lossas varsamt innan karossen tvättas för hand.'],
    ['Rekond','En grundlig rengöring av kupé, textilier och paneler.'],
    ['Lackskydd','En skyddande yta som gör bilen lättare att hålla ren.'],
  ].filter(([name])=>[plan.purpose,plan.architecture,plan.audience,...plan.pages.map(p=>p.purpose),...plan.steps,...plan.features.map(f=>f.name)].join(' ').toLowerCase().includes(name.toLowerCase()))
  const list = services.map(([name,desc],i)=>`<details><summary><small>0${i+1}</small>${name}</summary><p>${desc}</p><a href="#boka">Boka ${name.toLowerCase()}</a></details>`).join('')
  const labels = plan.pages.map(p=>escapeHtml(p.title.slice(0,60))).join(' · ')
  const bodyHtml = `<div class="${key}">
<header><strong>${brand}</strong><nav><a href="#tjanster">Tjänster</a><a href="#bil">Före &amp; efter</a><a href="#om">Om oss</a></nav><a class="book" href="#boka">Boka tid</a></header>
<main><section class="track" id="bil"><div class="stage">
<div class="copy"><small>Bilvård / ${key==='visual'?'Före &amp; efter':'Detaljerna gör skillnaden'}</small>
<h1>${headline}</h1>${key==='structured' && list?list:'<a class="book" href="#tjanster">Se behandlingar ↓</a>'}</div>
<div class="viewer" role="group" aria-label="Jämför före och efter tvätt">${choices}<div class="shot">${photos}</div></div>
</div></section>
<section class="info" id="tjanster"><div><small>Behandlingar</small><h2>Från tvätt till finish.</h2></div><div>${key!=='structured' && list?list:'<p>Berätta hur du använder bilen och vad du vill förbättra så hittar vi en behandling som passar.</p><a href="#boka">Välj behandling</a>'}</div></section>
<section class="info" id="om"><h2>${brand}</h2><p>En ren bil börjar i detaljerna. I skarvarna, längs fälgarnas insidor och där handen möter ratten.</p></section>
<section class="info" id="boka"><h2>Boka tid</h2><div><label>Välj behandling<select><option>Jag vill ha råd</option>${services.map(([name])=>'<option>'+name+'</option>').join('')}</select></label><p>Förhandsvisning · Bokning och kontakt kräver anslutning. Inget skickas.</p></div></section>
</main><footer>${labels}<p>AI-genererad illustration av tvättens effekt.</p></footer></div>`
  const css = `
*{box-sizing:border-box}
body{margin:0;background:${visual?.palette.background??'#090d11'};color:${visual?.palette.foreground??'#f3f6fa'};--ice:${visual?.palette.accent??'#b5e3fc'};font:16px/1.5 Arial,sans-serif;overflow-wrap:anywhere}
header,nav,.stage,.viewer{display:flex;align-items:center}
header{padding:18px 5%;justify-content:space-between;gap:15px;border-bottom:1px solid #879eb343;position:relative;z-index:2}
strong{font-size:clamp(17px,2vw,26px);letter-spacing:-.05em}
nav{gap:3vw;font-size:14px}
a{color:inherit;text-decoration:none}
a:hover{text-decoration:underline}
.book{display:inline-block;padding:13px 24px;border-radius:32px;background:var(--ice);color:${visual?.palette.background??'#081016'};font-size:14px;font-weight:bold;white-space:nowrap}
.track{padding-bottom:50vh}
.stage{height:clamp(470px,76vh,860px);position:sticky;top:0;isolation:isolate;justify-content:space-between;padding:0 5%}
small{font:600 11px/1.5 Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:var(--ice)}
h1,h2{font-family:${visual?.font==='serif'?'Georgia,serif':'Arial,sans-serif'};font-size:clamp(48px,7vw,128px);line-height:.96;letter-spacing:-.065em;font-weight:500;margin:20px 0 36px}
h2{font-size:clamp(32px,4.6vw,78px);margin:10px 0}
.viewer{position:relative;justify-content:center;align-items:flex-end;padding-bottom:22px;isolation:isolate;width:54%;height:90%}
.shot,.shot img,.shot:after{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.shot{z-index:-1;background:#0b0f13}
.shot:after{content:"";background:linear-gradient(transparent 72%,#02070dd6)}
.care-after{z-index:1;clip-path:inset(0 0 0 48%)}
.shot:after{z-index:2}
.viewer input{position:absolute;width:1px;height:1px;opacity:0}
.viewer label{cursor:pointer;color:white;background:#09121de8;padding:12px 18px;font-size:13px;z-index:3}
.viewer label:first-of-type{border-radius:24px 0 0 24px}
.viewer label:last-of-type{border-radius:0 24px 24px 0}
input:checked+label{background:#d6eeff;color:#081522}
input:focus-visible+label{outline:3px solid #63caff}
#before:checked~.shot .care-after{clip-path:inset(0 0 0 100%)}
#after:checked~.shot .care-after{clip-path:inset(0)}
@keyframes wash{from{clip-path:inset(0 0 0 var(--start,88%))}to{clip-path:inset(0)}}
@supports(animation-timeline:scroll()){
@media(prefers-reduced-motion:no-preference){
#auto:checked~.shot .care-after{animation:wash linear both;animation-timeline:scroll(root);animation-range:0px 48vh}
}}
.info{display:grid;grid-template-columns:1fr 1fr;gap:5%;padding:6vw 5%;border-top:1px solid #879eb343}
p{max-width:42ch;opacity:.85}
details,select{border:0;border-bottom:1px solid #879eb368;padding:16px 0}
summary{cursor:pointer;list-style:none;font-size:20px}
summary:after{content:"+";float:right}
details[open] summary:after{content:"−"}
summary small{margin-right:20px}
select{display:block;width:100%;background:#172029;color:white;padding:14px;margin-top:8px;font-size:16px}
footer{padding:4% 5%;font-size:13px;opacity:.8}
` + ({
    editorial:`.editorial .stage{background:#050a0e;color:#fff}.editorial .viewer{position:absolute;inset:0 0 0 auto;width:81%;height:100%;z-index:-1}.editorial .shot:after{background:linear-gradient(90deg,#050a0e,transparent 58%),linear-gradient(transparent 70%,#050a0ecc)}.editorial .shot img{object-position:38% center}.editorial .copy{pointer-events:none}.copy a{pointer-events:auto}.editorial small{color:#b5e3fc}`,
    visual:`.visual .stage{flex-direction:column;text-align:center;padding:3vh 5% 0;height:clamp(560px,88vh,980px);--start:52%}.visual .viewer{width:100%;min-height:0;flex:1}.visual h1{margin:8px 0 24px;font-weight:bold}.visual .copy a{display:none}.visual .shot img{object-fit:contain}.visual .shot{background:#070b0f}`,
    structured:`.structured .copy{width:41%}.structured h1{font-size:clamp(40px,5vw,88px)}.structured .stage{min-height:560px;height:auto;padding-block:4vh}.structured .viewer{height:72vh;min-height:460px}.structured .shot img{object-position:25% center}.structured .book{border-radius:3px}`
  })[key] + `
@media(max-width:720px){
nav{display:none}header{padding:13px 5%}.book{padding:11px 16px;font-size:13px}
.stage,.structured .stage,.visual .stage{flex-direction:column;height:auto;min-height:0;gap:22px;padding:32px 0 0}
.copy,.structured .copy{width:90%}h1,.structured h1{font-size:clamp(42px,11vw,68px);margin:12px 0 16px}
.viewer,.structured .viewer,.visual .viewer,.editorial .viewer{width:100%;position:relative;height:clamp(236px,68vw,420px);min-height:0;flex:auto;z-index:0;padding-bottom:10px}
.editorial .shot:after{background:linear-gradient(#050a0e,transparent 22%,transparent 68%,#050a0e)}.visual .shot img{object-fit:cover}
.info{grid-template-columns:1fr;padding:40px 5%;gap:16px}
summary{font-size:17px}details{padding:10px 0}.viewer label{padding:12px 15px}
}
@supports not (animation-timeline:scroll()){.track{padding-bottom:0}#auto+label{font-size:0}#auto+label:after{content:"Jämför";font-size:13px}}
@media(prefers-reduced-motion:reduce){.track{padding-bottom:0}#auto+label{font-size:0}#auto+label:after{content:"Jämför";font-size:13px}}`
  const draft:WebsiteDraft = {format:'static-website.v1', title:plan.title.slice(0,200), css,
    pages:[{key:'index',title:plan.title.slice(0,200),bodyHtml,behaviors:[]}]}
  return {title,summary,draft}
}
