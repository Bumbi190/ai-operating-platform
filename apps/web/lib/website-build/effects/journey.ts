import { escapeHtml as esc } from '../preview-runtime'
import type { Settings } from './scene'

export function journeyMarkup(s: Settings, images: string) {
  const j = s.journey!
  const chapters = [
    [s.title, s.detail],
    [j.middle, j.process],
    [j.end, j.result],
  ]
  return `<section id="story" class="journey" aria-label="Bildresa"><div id="stage">
 <div id="photographs" class="${s.frames ? 'custom' : 'car'}">${images}</div>
 <div id="narrative">
 <small>${esc(s.label)}</small>
 <div id="chapters" aria-live="polite" aria-atomic="true">${chapters.map(([title, text], i) => `<div ${i ? 'hidden' : ''}><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`).join('')}</div>
 <div id="offer"><button type="button" id="advance" data-target="${esc(j.target)}">${esc(j.cta)} <span aria-hidden="true">↘</span></button>${j.price ? '<b>' + esc(j.price) + '</b>' : ''}</div>
 </div>
 <nav id="steps" aria-label="Välj steg">${chapters.map(([title], i) => `<button type="button" aria-label="${i + 1}. ${esc(title)}" aria-pressed="${i === 0}">0${i + 1}</button>`).join('')}</nav>
 <div id="trace"></div></div></section>`
}
export const journeyStyle = String.raw`
#story.journey{height:300vh;height:300svh;background:#10171e;color:#fff;--accent:#ffb36b}
.journey #stage:before{background:linear-gradient(90deg,#080e14ef 0%,#080e14aa 32%,transparent 72%),linear-gradient(0deg,#03060888,transparent 28%)}
#photographs,#photographs img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
#photographs{z-index:-2;overflow:hidden}
#photographs.car img{object-position:68% 50%}
#photographs img:first-child{filter:grayscale(.88)}
#narrative{left:6%;top:50%;transform:translateY(-50%);width:43%;max-height:92%;overflow:auto;scrollbar-width:thin;padding:5px}
.journey small{color:var(--accent)}
.journey h2{font:600 clamp(26px,min(5.3vw,9vh),92px)/1.02 Arial,sans-serif;letter-spacing:-.055em;text-wrap:balance}
.journey p{font-size:clamp(14px,min(1.45vw,3.2vh),21px);line-height:1.35;margin:0}
#offer,#steps{display:flex;align-items:center;gap:12px}
#offer{margin-top:clamp(12px,4vh,36px);flex-wrap:wrap}
#offer b{font:600 16px Arial;color:white}
.journey button{cursor:pointer;min-height:44px;min-width:44px;border:1px solid #fff8;border-radius:32px;background:#10171edd;color:white;font:600 14px Arial;padding:0 12px;overflow-wrap:anywhere}
.journey button:focus-visible{outline:3px solid white;outline-offset:2px}
.journey #advance,#steps button[aria-pressed=true]{background:var(--accent);border-color:transparent;color:#15130f}
.journey #advance{padding:10px 20px}
#advance span{margin-left:8px}
#steps{right:4%;top:50%;transform:translateY(-50%);flex-direction:column}
#trace{bottom:0;left:0;height:4px;width:100%;background:var(--accent);transform-origin:left}
@media (max-aspect-ratio: 1/1){
 .journey #stage:before{background:linear-gradient(#080e14dd,transparent 22%,transparent 40%,#080e14ed 66%,#080e14)}
 #photographs{height:68%}
 #photographs.car{top:12%;height:47%}
 #steps{top:3%;right:5%;transform:none;flex-direction:row;gap:6px}
 #narrative{left:5%;width:90%;top:auto;bottom:5%;max-height:62%;transform:none;text-shadow:0 2px 8px #000}
 .journey h2{font-size:clamp(24px,min(9vw,5.5vh),62px)}
 #offer{margin-top:16px}
}
@media(max-height:500px) and (min-aspect-ratio:1/1){
 #narrative{width:63%}
 #offer{margin-top:10px}
 .journey h2{font-size:min(6vw,8vh)}
}
@media(prefers-reduced-motion:reduce){#trace{display:none}}
`

export const journeyScript = String.raw`
const photos=Array.from($('photographs').children)
const steps=Array.from($('steps').children)
const panels=Array.from($('chapters').children)
let selected=-1,manual=0
function draw(t){
 if(reduced.matches)t=manual/2
 const index=Math.round(t*2)
 if(selected!==index){
   selected=index
   panels.forEach((panel,i)=>{
     panel.hidden=i!==index
     steps[i].setAttribute('aria-pressed',String(i===index))
   })
   $('narrative').scrollTop=0
 }
 const zoom=reduced.matches?1:1+.065*Math.sin(Math.PI*t)
 $('photographs').style.transform='scale('+zoom+')'
 if(photos.length===2){
   photos[1].style.clipPath='inset(0 '+(100-100*ease(t))+'% 0 0)'
 }else{
   photos[1].style.opacity=String(ease(t*2))
   photos[2].style.opacity=String(ease(t*2-1))
 }
 $('trace').style.transform='scaleX('+(0.04+.96*t)+')'
}
steps.forEach((button,i)=>button.onclick=()=>{
 manual=i
 if(!reduced.matches){
  const box=story.getBoundingClientRect()
  window.scrollBy({top:box.top+(box.height-stage.clientHeight)*i/2,behavior:'instant'})
 }
 requestDraw()
})
const advance=$('advance')
const content=()=> {
 let el=host.nextElementSibling
 while(el && ['SCRIPT','STYLE','LINK'].includes(el.tagName))el=el.nextElementSibling
 return el
}
advance.onclick=()=>{
 const el=document.getElementById(advance.dataset.target)||content()
 if(!el)return
 if(!el.hasAttribute('tabindex')&&el.tabIndex<0)el.setAttribute('tabindex','-1')
 el.focus({preventScroll:true})
 el.scrollIntoView({block:'start',behavior:'instant'})
}
function checkDestination(){
 if(!content()){
   advance.disabled=true
   advance.title='Knappen leder vidare i webbpreview och export.'
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',checkDestination,{once:true})
else checkDestination()
`
