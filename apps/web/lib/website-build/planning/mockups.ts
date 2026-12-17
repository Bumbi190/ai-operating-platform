import 'server-only'
import {composeMockup} from './compose-mockup'
import {carCareMockup,isCarCarePlan} from '../templates/car-care'
import {assertCinematicPlan,cinematicReviewDraft,cinematicReference} from '../studio/cinematic-binding'
import {createHash} from 'node:crypto'
import {compileWebsiteArtifact} from '../artifact'
import {escapeHtml} from '../preview-runtime'
import type {WebsiteDraft} from '../types'
import type {PlanContent} from './types'
import {parseWebsiteVisualStyle} from './visual-style'
import {DEALER_SHOWROOM_STARTER} from './dealer-showroom'
import {dealerShowroomDraft} from '../templates/dealer-showroom-starter'
import {premiumDealerStarterDraft} from '../templates/premium-dealer-starter'
export type WebsiteMockupDraft={key:string;title:string;summary:string;draft:WebsiteDraft;canonicalDraft:string;sha256:string}
export const MOCKUP_DRAFT_BYTES=48000
const directions=[
 {key:'editorial',title:'Redaktionell',summary:'Stor typografi, tydlig hierarki och en luftig uppdelning.'},
 {key:'visual',title:'Bild i fokus',summary:'En framträdande bildyta med text och handling bredvid.'},
 {key:'structured',title:'Tydlig struktur',summary:'En samlad introduktion och innehåll i lättöverskådliga sektioner.'},
] as const
const shorten=(s:string,n:number)=>s.length<=n?s:s.slice(0,n).replace(/\s+\S*$/,'')+'…'
export function createWebsiteMockups(content:PlanContent):WebsiteMockupDraft[]{
 if(content.design.cinematic){const binding=assertCinematicPlan(content);return directions.map((direction,index)=>{const draft=cinematicReviewDraft(binding,direction.key),canonicalDraft=JSON.stringify(draft);return {...direction,title:['Bilhallen','Roadster','Filmvisningen'][index],summary:'Samma versionslåsta paket, visat från olika ingångar.',draft,canonicalDraft,sha256:createHash('sha256').update(canonicalDraft).digest('hex')}})}
 const care=!content.design.starter && isCarCarePlan(content)
 if(content.design.starter||care){return directions.map(direction=>{
  const proposal=care?carCareMockup(content,direction.key):null
  const draft=proposal?composeMockup(content,direction.key,proposal.draft,true):content.design.starter===DEALER_SHOWROOM_STARTER?dealerShowroomDraft(content,direction.key):premiumDealerStarterDraft(content,direction.key)
  compileWebsiteArtifact(draft)
  const canonicalDraft=JSON.stringify(draft)
  if(Buffer.byteLength(canonicalDraft,'utf8')>MOCKUP_DRAFT_BYTES)throw Error('MOCKUP_TOO_LARGE')
  return {...direction,...proposal,draft,canonicalDraft,sha256:createHash('sha256').update(canonicalDraft).digest('hex')}
 })}
 const e=escapeHtml,style=content.design.style.toLocaleLowerCase('sv-SE')
 const visual=Object.hasOwn(content.design,'visual')?parseWebsiteVisualStyle(content.design.visual):null
 const dark=/mörk|dark|svart|natt/.test(style),warm=/varm|warm|natur|trä/.test(style)
 const tokens={background:dark?'#0c1016':warm?'#f5f0e7':'#f5f8fc',foreground:dark?'#f4f7fc':'#162032',muted:dark?'#c6ced9':'#4b5563',accent:warm?(dark?'#e2bf7a':'#765220'):(dark?'#8fbaff':'#1e40af'),panel:dark?'#19202a':'#ffffff',...(visual?{...visual.palette,muted:visual.palette.foreground,panel:visual.palette.background}:{})}
 const instruction=/\b(skapa|bygg|utforma|visa|presentera|designa|gör|utveckla|create|build|design|develop)\b|webbplats|hemsida|sajten ska/i
 const brand=e(shorten(content.title,80)),headline=instruction.test(content.purpose)?brand:e(shorten(content.purpose,110))
 const pages=content.pages.map(p=>'<article class="page-card"><h3>'+e(shorten(p.title,80))+'</h3><p>'+(instruction.test(p.purpose)?'':e(shorten(p.purpose,240)))+'</p></article>').join('')
 const features=content.features.length?'<section class="features" aria-label="Planerade funktioner">'+content.features.map(f=>'<p><strong>'+e(shorten(f.name,64))+'</strong></p>').join('')+'</section>':''
 const base=':root{--bg:'+tokens.background+';--fg:'+tokens.foreground+';--muted:'+tokens.muted+';--accent:'+tokens.accent+';--panel:'+tokens.panel+'}body{background:var(--bg);color:var(--fg);font:16px/1.65 system-ui,-apple-system,Segoe UI,sans-serif}.site{max-width:1240px;margin:auto;padding:24px clamp(20px,5vw,72px);overflow-wrap:anywhere}.masthead{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:8px 0 25px;border-bottom:1px solid currentColor}.brand{font-size:23px;font-weight:650;letter-spacing:-.04em}.masthead nav{display:flex;gap:22px;flex-wrap:wrap;font-size:13px}a{color:inherit;text-decoration:none}a:focus-visible{outline:3px solid var(--accent);outline-offset:5px}.hero{display:grid;grid-template-columns:1.1fr 1fr;gap:52px;align-items:center;padding:72px 0}.eyebrow{font-size:13px;color:var(--accent);margin:0 0 22px}.hero h1{font-size:clamp(38px,5.8vw,78px);line-height:1.03;letter-spacing:-.055em;font-weight:550;margin:0 0 28px}.intro{color:var(--muted);font-size:17px;max-width:46ch}.cta{display:inline-block;margin-top:22px;padding:14px 23px;background:var(--accent);color:var(--bg);border:1px solid var(--accent);border-radius:4px;font-weight:650}.art{position:relative;isolation:isolate;min-height:380px;display:flex;align-items:flex-end;padding:25px;overflow:hidden;background:var(--panel);border-radius:120px 120px 8px 8px}.art:before{content:"";position:absolute;z-index:-1;width:70%;height:76%;top:12%;left:15%;border-radius:50% 50% 10% 10%;background:var(--accent);opacity:.22}.art:after{content:"";position:absolute;z-index:-1;width:42%;height:55%;top:22%;left:29%;border:1px solid var(--accent);border-radius:50% 50% 4px 4px}.art span{display:block;font-size:12px;color:var(--muted);padding:7px 11px;border:1px solid currentColor;border-radius:30px}.section-heading{display:flex;align-items:baseline;gap:20px;justify-content:space-between;margin:16px 0 25px}.section-heading h2{font-size:30px;line-height:1.15;letter-spacing:-.035em;font-weight:550;margin:0}.section-heading p{color:var(--muted);font-size:13px}.pages{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}.page-card{padding:28px;background:var(--panel);border:1px solid currentColor;border-radius:6px}.page-card h3{font-size:21px;line-height:1.2;letter-spacing:-.02em;font-weight:550;margin:0 0 14px}.page-card p{font-size:14px;color:var(--muted);margin:0}.features{display:flex;gap:22px;flex-wrap:wrap;border-top:1px solid currentColor;margin-top:50px;padding-top:18px}.features p{flex:1;min-width:160px;margin:0}.features strong,.features span{display:block}.features span{color:var(--muted);font-size:12px}.footer{display:flex;justify-content:space-between;gap:20px;margin-top:55px;padding:25px 0 4px;font-size:13px;border-top:1px solid currentColor;color:var(--muted)}@media(max-width:680px){.site{padding:18px 22px}.masthead{gap:16px;align-items:flex-start}.masthead nav{gap:10px;font-size:12px}.hero{grid-template-columns:1fr;gap:28px;padding:42px 0}.hero h1{font-size:clamp(36px,11vw,58px)}.intro{font-size:16px}.art{min-height:260px}.pages{grid-template-columns:1fr}.section-heading{align-items:flex-start;flex-direction:column;gap:5px}.page-card{padding:24px}.footer{flex-wrap:wrap}}'
 return directions.map(direction=>{
  const variant=direction.key==='editorial'?'.hero h1,.section-heading h2,.page-card h3{font-family:Georgia,Times New Roman,serif}.art{transform:rotate(2deg);margin:12px}.page-card{border:0;border-top:1px solid currentColor;border-radius:0;background:transparent;padding:25px 0}':direction.key==='visual'?'.hero{grid-template-columns:1fr 1.15fr}.art{order:-1;border-radius:8px;min-height:470px}.hero h1{font-size:clamp(38px,5vw,68px)}.page-card{border:0}@media(max-width:680px){.hero{grid-template-columns:1fr}.art{order:0;min-height:300px}}':'.hero{grid-template-columns:1fr;text-align:center;max-width:900px;margin:auto;padding-bottom:40px}.hero h1{max-width:17ch;margin-left:auto;margin-right:auto}.intro{margin-left:auto;margin-right:auto}.art{min-height:280px;border-radius:12px;max-width:100%;width:100%}.art:before{width:45%;left:27.5%}.art:after{width:26%;left:37%}.cta{border-radius:30px}.page-card{border:0;border-radius:12px}@media(max-width:680px){.hero{padding-top:38px}.art{min-height:220px}}'
  const explicitFont=visual?'.hero h1,.section-heading h2,.page-card h3{font-family:'+(visual.font==='serif'?'Georgia,serif':'system-ui,sans-serif')+'}':''
  const baseDraft:WebsiteDraft={format:'static-website.v1',title:content.title.slice(0,200),css:base+variant+explicitFont,pages:[{key:'index',title:content.title.slice(0,200),bodyHtml:'<div class="site"><header class="masthead"><a class="brand" href="#">'+brand+'</a><nav aria-label="Huvudnavigation"><a href="#innehall">Utforska</a><a href="#om">Om '+brand+'</a></nav></header><main><section class="hero"><div class="hero-copy"><p class="eyebrow">'+e(shorten(content.pages[0]?.title??'',80))+'</p><h1>'+headline+'</h1><p class="intro">'+content.pages.slice(1,5).map(p=>e(shorten(p.title,60))).join(' · ')+'</p><a class="cta" href="#innehall">Se mer</a></div><div class="art" role="img" aria-label="Plats för din bild"><span>Din bild här</span></div></section><section id="innehall"><div class="section-heading"><h2>Utforska '+brand+'</h2></div><div class="pages">'+pages+'</div></section>'+features+'</main><footer class="footer" id="om"><strong>'+brand+'</strong><span>'+e(shorten(content.pages[0]?.title??'',80))+'</span></footer></div>',behaviors:[]}]}
  const draft=composeMockup(content,direction.key,baseDraft)
  compileWebsiteArtifact(draft)
  const canonicalDraft=JSON.stringify(draft)
  if(Buffer.byteLength(canonicalDraft,'utf8')>MOCKUP_DRAFT_BYTES)throw new Error('MOCKUP_TOO_LARGE')
  return {...direction,draft,canonicalDraft,sha256:createHash('sha256').update(canonicalDraft).digest('hex')}
 })
}
export function validateMockupReference(value:unknown):WebsiteDraft{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('INVALID_DESIGN_REFERENCE')
 const v=value as Record<string,unknown>
 if(typeof v.canonicalDraft!=='string'||Buffer.byteLength(v.canonicalDraft,'utf8')>MOCKUP_DRAFT_BYTES||typeof v.sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.sha256)||createHash('sha256').update(v.canonicalDraft).digest('hex')!==v.sha256)throw new Error('INVALID_DESIGN_REFERENCE')
 let draft:WebsiteDraft
 try{draft=JSON.parse(v.canonicalDraft);if(!cinematicReference(v))compileWebsiteArtifact(draft)}catch{throw new Error('INVALID_DESIGN_REFERENCE')}
 return draft
}
