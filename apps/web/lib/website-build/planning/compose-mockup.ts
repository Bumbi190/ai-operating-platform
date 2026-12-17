import type {PlanContent} from './types'
import type {WebsiteBehavior,WebsiteDraft} from '../types'
import {escapeHtml} from '../preview-runtime'
import {BUNDLED_DEMO_RASTERS, studioMedia} from '../assets/bundled-rasters'
import {effects,stylesheet} from '../studio/effects'
import {parseComposition} from './composition'

type Direction='editorial'|'visual'|'structured'
function resolve(plan:PlanContent,key:Direction,care:boolean){
  const c=plan.design.composition ? parseComposition(plan.design.composition) : {}
  const style=[plan.design.style,plan.design.reference].join(' ').toLowerCase()
  const topic=[plan.title,plan.purpose,...plan.pages.map(p=>p.title)].join(' ').toLowerCase()
  const brief=[topic,style,plan.architecture,...plan.features.map(f=>f.name),...plan.steps].join(' ').toLowerCase()
  const automotive=care||/bilvård|bilrekond|bilhand|biltvätt|bilhall|sportbil|bilmodell|fordon|automotive/.test(topic)
  const visual=key==='visual', structured=key==='structured'
  const media=c.media && c.media!=='auto' ? c.media :
    /kaffe|rosteri|café|barista/.test(topic)?'coffee':
    /parfym|perfume|doftkollektion/.test(topic)?'scent':
    /arkitekt|kontor|inredning|akustik|coworking/.test(topic)?'atelier':
    /stenbrott|sandsten|natursten|öken/.test(topic)?'stone':
    automotive?'vehicle':'typography'
  const logo=c.logo && c.logo!=='auto'?c.logo:/ordmärke|wordmark|utan symbol/.test(style)?'wordmark':
    /monogram|initialer/.test(style)||care?'monogram':/sigill/.test(style)||media==='coffee'?'seal':structured?'wordmark':'monogram'
  const type=c.type && c.type!=='auto'?c.type:plan.design.visual?.font==='serif'?'classic':
    plan.design.visual?.font==='sans'?'modern':/kontrast|kursiv|serif|elegant|filmisk/.test(style)||care?'contrast':visual?'classic':'modern'
  const frame=c.frame && c.frame!=='auto'?c.frame:/sned|facett/.test(style)||care?'cut':
    /valv|båge/.test(style)?'arch':/rund/.test(style)?'soft':structured?'square':visual?'soft':'arch'
  const surface=c.surface && c.surface!=='auto'?c.surface:/glass|glas|frost/.test(style)||care||visual?'glass':'solid'
  const model=automotive && media!=='scent' && c.model!=='none' && !/utan 3d|ingen 3d|no 3d/.test(brief) &&
    (c.model==='concept-car'||/\b3d\b|\bglb\b/.test(brief))
  const motion=c.motion && c.motion!=='auto'?c.motion:/utan (animation|rörelse)|statiskt uttryck/.test(style)?'none':
    /hopp|lekfull/.test(style)?'jump':media==='coffee'?'fill':/förflytt|glid|travel/.test(style)?'travel':'reveal'
  return {c,logo,type,frame,surface,model,motion,media}
}

function illustration(name:string){
  const image=studioMedia.find(r=>r.name===name)??BUNDLED_DEMO_RASTERS.find(r=>r.name===name)
  if(!image)throw Error('MISSING_STUDIO_IMAGE')
  return image
}

function sequence(names:string[],label:string,behaviors:WebsiteBehavior[]){
  const targetIds=names.map((_,i)=>'os-view-'+i)
  behaviors.push({kind:'spin',triggerId:'os-angle',targetIds})
  return '<div class="os-sequence">'+names.map((name,i)=>{
    const image=illustration(name)
    return `<img id="${targetIds[i]}" src="${image.id}" alt="${escapeHtml(image.alt)}"${i?' hidden':''}>`
  }).join('')+`<label>${label}<input type="range" id="os-angle" min="0" max="${names.length-1}" step="1" value="0"></label></div>`
}
function vehicle(behaviors:WebsiteBehavior[]){
  const assetId='vehicle3d:demo-motors-concept-v1'
  const frames=Array.from({length:12},(_,i)=>'concept-spin-'+String(i).padStart(2,'0'))
  const fallback=sequence(frames,'Dra för att byta vinkel',behaviors)
  behaviors.push({kind:'model3d',triggerId:'os-vehicle',targetIds:['os-angles'],assetId})
  return `<section class="os-model"><h2>Se lacken ur fler vinklar</h2><p>Fiktiv konceptbil · 3D med bildserie som alternativ</p><div id="os-vehicle" data-vehicle-3d="${assetId}" aria-label="Rotera konceptbilen" hidden></div><div id="os-angles">${fallback}</div></section>`
}

const frames={
  cut:'clip-path:polygon(0 0,92% 0,100% 14%,100% 100%,8% 100%,0 86%);border-radius:0',
  arch:'border-radius:48% 48% 3% 3% / 34% 34% 3% 3%',
  soft:'border-radius:clamp(22px,4vw,70px)',
  square:'border-radius:0',
}

export function composeMockup(plan:PlanContent,key:Direction,draft:WebsiteDraft,care=false):WebsiteDraft{
  const {c,logo,type,frame,surface,model,motion,media}=resolve(plan,key,care)
  const page=draft.pages[0],behaviors=[...page.behaviors]
  const words=plan.title.match(/[\p{L}\p{N}]+/gu)??[]
  const initials=escapeHtml(words.slice(0,2).map(s=>Array.from(s)[0]).join('').toLocaleUpperCase('sv-SE'))
  const mark=logo==='wordmark'?'':`<span aria-hidden="true" class="os-mark ${logo}">${initials}</span>`
  const wrap=(value:string)=>{
    const n=value.lastIndexOf(' ')
    return n>0?escapeHtml(value.slice(0,n))+' <em>'+escapeHtml(value.slice(n+1))+'</em>':escapeHtml(value)
  }
  let html=page.bodyHtml.replace(care?'<header><strong>':'<a class="brand" href="#">',m=>m+mark)
  if(c.headline)html=html.replace(/<h1>[\s\S]*?<\/h1>/,()=>'<h1>'+wrap(c.headline!)+'</h1>')
  else if(care)html=html.replace(/<br>([^<]+)<\/h1>/,'<br><em>$1</em></h1>')

  if(c.intro)html=html.replace(care?/<\/h1>/:/<\/h1><p class="intro">[\s\S]*?<\/p>/,()=>'</h1><p class="intro">'+escapeHtml(c.intro!)+'</p>')
  if(c.action)html=html.replace(care?'Se behandlingar ↓':'Se mer',()=>escapeHtml(c.action!))
  const effect=effects.find(item=>item.id===motion)
  const animated=effect?'os-'+effect.id:''
  if(!care){
    let art=''
    if(media==='scent')art=sequence([-16,-8,0,8,16].map(i=>'scent'+i),'Vrid flaskan · fem bildvinklar',behaviors)
    else if(media!=='typography'){
      const r=illustration(media==='vehicle'?'showroom-hero':media)
      art=`<img class="os-photo ${motion==='reveal'||motion==='fill'?animated:''}" src="${r.id}" alt="${escapeHtml(r.alt)}">`
    }else art=`<span aria-hidden="true" class="os-letter ${animated}">${initials}</span>`
    html=html.replace(/<div class="art"[^>]*>[\s\S]*?<\/div>/,()=>'<div class="art os-art">'+art+'</div>')
  }
  if(model)html=html.replace('</main>',()=>vehicle(behaviors)+'</main>')
  const marker=`<span class="os-signature" aria-hidden="true"><span class="${animated}"></span></span>`
  html=html.replace('<h1>',()=>marker+'<h1>')
  const header=type==='classic'?'Georgia,serif':'StudioSans,system-ui,sans-serif'
  const glass=surface==='glass'?'background:linear-gradient(115deg,#9ac5ec24,#a3b4ce0d);backdrop-filter:blur(22px);border:1px solid #98abc35c;border-radius:22px;padding:clamp(18px,3vw,44px)':''
  const css=`
:root{--studio-type:v1}
body{font-family:StudioSans,system-ui,sans-serif;--shine:var(--ice,var(--accent,#92c6de))}
header strong,.masthead .brand{display:flex;align-items:center;gap:12px;line-height:1.04;font-weight:700;letter-spacing:-.04em}
.os-mark{display:inline-grid;place-items:center;flex:none;font:900 1.4em/1 Arial,sans-serif;letter-spacing:-.11em;padding-right:.12em;color:var(--shine)}
.os-mark.monogram{transform:skewX(-18deg) scaleX(1.05);background:linear-gradient(currentColor,#8297ab 54%,currentColor 58%);background-clip:text;-webkit-text-fill-color:transparent}
.os-mark.seal{border:1px solid;border-radius:50%;width:2.55em;height:2.55em;letter-spacing:-.07em;font:italic 1.05em Georgia,serif}
main h1,main h2,.site .hero h1,.site .section-heading h2{font-family:${header};font-weight:400;letter-spacing:-.055em;line-height:1.02;text-wrap:balance}
main h1 em{font-family:${type==='contrast'?'StudioItalic,Georgia,serif':header};font-weight:400;color:var(--shine);font-size:${type==='contrast'?'1.09em':'1em'}}
.editorial .stage .copy h1{font-size:clamp(49px,6.35vw,126px)}
.viewer input:checked+label{background:var(--ice);color:var(--paper,#07141e)}
header .book,.stage .book{border-radius:4px;clip-path:polygon(0 0,100% 0,100% calc(100% - 11px),calc(100% - 11px) 100%,0 100%)}
.track{padding-bottom:0}
@supports(animation-timeline:scroll()){
@media(prefers-reduced-motion:no-preference){.track:after{content:"";display:block;height:${motion==='none'?'0':'50vh'}}}}
.stage .copy .intro{max-width:29ch}.editorial .stage .copy{max-width:44%}.editorial .stage .copy em{color:#b6e4ff}
@media(max-width:720px){
.editorial .stage .copy{max-width:90%}
.editorial .stage .copy h1{font-size:clamp(42px,11vw,68px)}
.editorial .stage{min-height:calc(100svh - 68px);justify-content:space-evenly;gap:12px;padding-top:14px}
.editorial .stage .viewer{min-height:clamp(250px,36svh,440px)}
.editorial .shot img{object-position:32% center}
.editorial .stage .viewer .shot{border-radius:0}
.editorial .stage .viewer .shot:after{background:linear-gradient(#050a0e,transparent 20%,transparent 68%,#050a0e)}
header .book{padding:10px 14px}
}
.os-signature{display:block;width:60px;height:24px;padding-top:10px;overflow:hidden}
.os-signature span{display:block;height:4px;background:var(--shine);transform-origin:left}
.site .art.os-art,.viewer .shot{${frames[frame]};overflow:hidden}
.site .art.os-art{padding:0;display:grid;place-items:center;min-height:0;aspect-ratio:${key==='structured'?'2/1':'1.12'};width:100%;margin:0;transform:none;position:relative}
.art.os-art:before,.art.os-art:after{display:none}
.art .os-letter{padding:0;border:0;background:none;color:var(--accent);font:italic clamp(60px,13vw,230px)/1 StudioItalic,Georgia,serif;letter-spacing:-.08em}
.os-art .os-photo{position:absolute;width:100%;height:100%;inset:0;object-fit:cover}
.site .os-art:has(.os-sequence){aspect-ratio:auto;clip-path:none;border-radius:0}
.os-sequence{width:100%;text-align:center}.os-sequence img{width:100%;max-height:52vh;object-fit:contain;display:block}
.os-sequence label{display:block;padding:18px;font:14px StudioSans,system-ui,sans-serif}
.os-sequence input{display:block;width:min(90%,420px);height:34px;margin:auto;accent-color:var(--shine)}
.os-model{margin:5vw auto;max-width:1100px;padding:5vw}
${model?`#os-vehicle{position:relative;min-height:300px;height:48vh;overflow:hidden;border-radius:22px}
.model3d-poster,.model3d-canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.model3d-canvas{touch-action:pan-y}.model3d-status{position:absolute;bottom:0}`:''}
footer.footer,main+footer{${glass};margin:4vw auto;max-width:92%}
@media(max-width:680px){.site .masthead{flex-wrap:wrap}.site .art.os-art{aspect-ratio:auto;min-height:260px}.site .hero:has(.os-art){grid-template-columns:1fr}header strong,.masthead .brand{gap:7px;font-size:17px}.os-mark{font-size:1.1em}.copy .intro{font-size:14px}}
${effect?stylesheet(effect):''}
${care&&motion!=='none'?`@supports (animation-timeline:scroll()){
@media(prefers-reduced-motion:no-preference){
@keyframes os-drive{from{transform:scale(1.09) translateX(3%)}to{transform:scale(1) translateX(0)}}
.viewer .shot img{animation:os-drive linear both;animation-timeline:scroll(root);animation-range:0px 48vh}
#auto:checked~.shot img.care-after{animation-name:wash,os-drive;animation-timeline:scroll(root),scroll(root);animation-range:0px 48vh,0px 48vh}
}}`:''}
${motion==='none'?'.track{padding-bottom:0}#auto:checked~.shot .care-after{animation:none}#auto+label{font-size:0}#auto+label:after{content:"Jämför";font-size:13px}':''}`
  return {...draft,css:draft.css+'\n'+css,pages:[{...page,bodyHtml:html,behaviors}]}
}
