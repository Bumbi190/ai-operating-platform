import { escapeHtml } from '../preview-runtime'
import type { Settings } from './scene'

export const serviceScripts = {
  wash: String.raw`function draw(p){
 const area=$('window'),w=area.clientWidth,h=area.clientHeight,mobile=w<700
 const k=ease((p-.12)/.77),x=mobile ? .5+.045*Math.sin(k*6.28):.72-.48*ease(p/.4)+.52*ease((p-.4)/.56)
 const y=.38+.66*k, head=$('mop')
 head.style.transform='translate3d('+(w*x-head.offsetWidth*.5)+'px,'+(h*y-head.offsetHeight*.75)+'px,0) rotate('+(-18*ease(p/.3)+5*Math.sin(k*6.28))+'deg)'
 head.style.opacity=1-ease((p-.77)/.19)
 $('foam').style.clipPath='inset('+(100*y)+'% 0 0)'
 $('foam').style.opacity=1-ease((p-.68)/.27)
}`,
  compare: String.raw`const slider=$('slider')
let manual=false
slider.oninput=slider.onpointerdown=slider.onfocus=()=>{manual=true;requestDraw()}
function draw(p){
 if(!manual)slider.value=reduced.matches?50:Math.round(78-58*ease(p/.6)+30*ease((p-.6)/.4))
 const value=slider.value
 $('result').style.clipPath='inset(0 0 0 '+value+'%)'
 $('line').style.left=value+'%'
 slider.setAttribute('aria-valuetext',value+' procent före och '+(100-value)+' procent efter')
}`,
  polish: String.raw`const find=q=>root.querySelector(q)
function draw(){}
const canvas=find('#window canvas'),ctx=canvas.getContext('2d'),pane=find('#window'),tool=find('#tool'),statusLine=find('#shineStatus')
// Track coverage on a tiny separate surface, never read back the visible canvas.
const grid=document.createElement('canvas')
grid.width=64;grid.height=40
const marks=grid.getContext('2d',{willReadFrequently:true})
let prev=null,cleared=false,active=null,auto=0,rotation=0,blade=0,frameId=0
let rect,hover=null,points=[],lastProgress=0
function pose(x,y,a=0){
 tool.style.transform='translate3d('+(x-blade/2)+'px,'+(y-4)+'px,0) rotate('+a+'rad)'
}
function stopWork(){
 cancelAnimationFrame(auto);cancelAnimationFrame(frameId)
 auto=frameId=0;points=[];hover=prev=null
 const id=active;active=null
 if(id!==null&&canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)
}
function fog(){
 stopWork();rotation=lastProgress=0;cleared=false
 pane.classList.remove('clean','busy')
 const w=canvas.width=canvas.clientWidth,h=canvas.height=canvas.clientHeight
 if(!w||!h)return
 blade=tool.offsetWidth
 marks.setTransform(64/w,0,0,40/h,0,0);marks.clearRect(0,0,w,h)
 ctx.fillStyle='#b9def0b5';ctx.fillRect(0,0,w,h)
 for(let i=0;i<Math.min(950,w*1.35);i++){
  const x=Math.random()*w,y=Math.random()*h,r=.4+Math.random()**4*5
  ctx.beginPath();ctx.ellipse(x,y,r,r*1.25,0,0,7);ctx.fillStyle='#fff3';ctx.fill();ctx.strokeStyle='#5e819947';ctx.stroke()
  ctx.beginPath();ctx.arc(x-r*.35,y-r*.5,r*.32,0,7);ctx.fillStyle='#fff9';ctx.fill()
 }
 pose(w*.56,h*.31,.18);statusLine.textContent='Dra för att putsa'
}
function wipe(){
 stopWork();cleared=true
 ctx.clearRect(0,0,canvas.width,canvas.height);pane.classList.remove('busy');pane.classList.add('clean')
 statusLine.textContent='Skinande rent!'
}
function stroke(x,y,angle){
 const half=blade*.50,c=half*Math.cos(angle),s=half*Math.sin(angle)
 const now={x,y,c,s},was=prev||now
 // Split the sweep at the centre to avoid gaps where the blade pivots.
 const path=new Path2D()
 for(const sign of [-1,1]){
  path.moveTo(was.x,was.y);path.lineTo(was.x+sign*was.c,was.y+sign*was.s)
  path.lineTo(x+sign*c,y+sign*s);path.lineTo(x,y);path.closePath()
 }
 for(const target of [ctx,marks]){
  target.globalCompositeOperation=target===ctx?'destination-out':'source-over'
  target.fillStyle=target.strokeStyle='black';target.lineJoin=target.lineCap='round'
  target.lineWidth=Math.max(14,blade*.11);target.fill(path);target.stroke(path)
  target.beginPath();target.moveTo(was.x,was.y);target.lineTo(x,y)
  target.lineWidth=blade*.54;target.stroke()
 }
 prev=now
}
function progress(){
 const data=marks.getImageData(0,0,64,40).data
 let sum=0
 for(let i=3;i<data.length;i+=4)sum+=data[i]
 lastProgress=sum/(255*64*40)
 if(lastProgress>=.74)wipe()
 else statusLine.textContent=Math.round(100*lastProgress)+' % putsat'
}
function locate(e){
 const w=rect.width,h=rect.height
 const x=Math.min(w,Math.max(0,e.clientX-rect.left)),y=Math.min(h,Math.max(0,e.clientY-rect.top))
 const lift=e.pointerType==='mouse'?0:Math.min(38,y*.55,(h-y)*.65)
 return {x,y:y-lift}
}
function flush(){
 frameId=0
 if(cleared||auto)return
 if(active===null){if(hover)pose(hover.x,hover.y);return}
 for(const pt of points){
  if(prev){
   const u=pt.x-prev.x,v=pt.y-prev.y,dist=Math.hypot(u,v)
   if(dist<1.2)continue
   // Keep the handle on the same side when reversing a stroke.
   const goal=Math.atan2(-u,v)
   const change=goal-rotation
   const turn=.5*Math.atan2(Math.sin(2*change),Math.cos(2*change))
   rotation+=turn*(1-Math.exp(-dist/22))
  }
  stroke(pt.x,pt.y,rotation)
 }
 points.length=0
 if(prev)pose(prev.x,prev.y,rotation)
}
function schedule(){if(!frameId)frameId=requestAnimationFrame(flush)}
canvas.onpointerdown=e=>{
 if(cleared||active!==null||e.button!==0)return
 stopWork();active=e.pointerId;rect=canvas.getBoundingClientRect()
 pane.classList.add('busy');canvas.setPointerCapture(active)
 rotation=0;points.push(locate(e));flush()
}
canvas.onpointermove=e=>{
 if(cleared)return
 if(active===null){
  if(!auto&&e.pointerType==='mouse'){hover={x:e.offsetX,y:e.offsetY};schedule()}
  return
 }
 if(active!==e.pointerId)return
 const p=locate(e),last=points.at(-1)
 if(last&&Math.hypot(last.x-p.x,last.y-p.y)<4)points[points.length-1]=p
 else if(points.length>=6)points[5]=p
 else points.push(p)
 schedule()
}
function finish(e){
 if(active!==e.pointerId)return
 if(e.type==='pointerup')points.push(locate(e))
 cancelAnimationFrame(frameId);flush();prev=active=null
 pane.classList.remove('busy');progress()
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=finish
find('#wipe').onclick=()=>{
 if(cleared||reduced.matches){wipe();return}
 stopWork();pane.classList.add('busy')
 const w=canvas.width,h=canvas.height,cols=Math.ceil(w/(blade*.9)),start=performance.now()
 let last=-1
 function pass(now){
  const progress=(now-start)/340,i=Math.floor(progress)
  if(i>=cols){wipe();return}
  const x=(i+.5)*w/cols,f=progress-i,y=(i%2?1-f:f)*h
  if(i!==last){prev=null;last=i;stroke(x,i%2?h:0,0)}
  stroke(x,y,0);pose(x,y)
  if(f>.9)stroke(x,i%2?0:h,0)
  auto=requestAnimationFrame(pass)
 }
 auto=requestAnimationFrame(pass)
}
find('#reset').onclick=fog
const initGlass=new IntersectionObserver(entries=>{
 if(!entries.some(entry=>entry.isIntersecting))return
 initGlass.disconnect()
 fog()
 new ResizeObserver(()=>{
 if(cleared||canvas.clientWidth===canvas.width&&canvas.clientHeight===canvas.height)return
 const copy=document.createElement('canvas')
 copy.width=canvas.width;copy.height=canvas.height
 copy.getContext('2d').drawImage(canvas,0,0)
 stopWork();pane.classList.remove('busy')
 canvas.width=canvas.clientWidth;canvas.height=canvas.clientHeight
 if(!canvas.width||!canvas.height)return
 ctx.drawImage(copy,0,0,canvas.width,canvas.height)
 marks.setTransform(64/canvas.width,0,0,40/canvas.height,0,0)
 blade=tool.offsetWidth;pose(canvas.width*.56,canvas.height*.31,.18)
 }).observe(pane)
},{rootMargin:'500px 0px'})
initGlass.observe(pane)
`,
}

export function serviceMarkup(s: Settings, photo: string, extra: string) {
  const art =
    s.kind === 'wash'
      ? photo + '<div id="foam"></div>' + extra
      : s.kind === 'compare'
        ? photo +
          extra +
          '<b>Före</b><b>Efter</b><i id="line"></i><input id="slider" type="range" min="0" max="100" value="50" aria-label="Jämför före och efter">'
        : photo +
          '<canvas aria-label="Dra över bilden eller använd knapparna"></canvas><div id="tool">' +
          extra +
          '</div><output id="shineStatus" aria-live="polite">Dra för att putsa</output>'
  return (
    '<div data-wb-scene="' +
    s.kind +
    '" style="display:block;position:relative;isolation:isolate"><template><style>' +
    css +
    '</style><section id="story" class="' +
    s.kind +
    '"><div id="stage"><div class="copy"><strong>' +
    escapeHtml(s.label) +
    '</strong><h2>' +
    escapeHtml(s.title) +
    '</h2><p>' +
    escapeHtml(s.detail) +
    '</p></div><div id="window">' +
    art +
    '</div>' +
    (s.kind === 'polish'
      ? '<div class="controls"><button type="button" id="wipe">Putsa hela rutan</button><button type="button" id="reset">Börja om</button></div>'
      : '') +
    '</div></section></template></div>'
  )
}
const css = String.raw`
:host{all:initial;display:block}*{box-sizing:border-box}
#story{height:185svh;background:linear-gradient(145deg,#e8faff,#abe0ff);color:#082e60;font:16px/1.35 system-ui;text-align:center;overflow-wrap:anywhere}
#stage{position:sticky;top:0;height:100svh;display:flex;flex-direction:column;align-items:center;padding:3svh 5%;gap:2svh}
#story.polish,#story.polish #stage{height:auto;position:relative}
.copy{max-width:68ch}h2{font-size:clamp(26px,5vw,68px);line-height:1.04;margin:.18em 0;letter-spacing:-.05em}p{margin:0}
#window{position:relative;overflow:hidden;border-radius:26px;width:min(100%,1080px);height:clamp(235px,54svh,640px);min-height:180px;contain:paint}
img,canvas,#foam,#slider{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
#foam{background:radial-gradient(circle at 34px 32px,#fff9 3px,transparent 11px,#fff8 13px,transparent 14px) 0 0/78px 67px,linear-gradient(#ebfbffeb,#98d8ff)}
#mop{width:min(74%,44svh);height:auto;transform-origin:50% 75%;will-change:transform}
#slider{opacity:0;cursor:ew-resize;margin:0;pointer-events:auto;touch-action:pan-y}
#window:focus-within{outline:3px solid #1854dc}
#line{position:absolute;top:0;bottom:0;left:50%;width:3px;background:white}
#line:before{content:'‹  ›';white-space:pre;position:absolute;top:50%;translate:-50% -50%;background:white;font:bold 24px/48px Arial;width:48px;border-radius:50%}
b,output{position:absolute;left:12px;top:12px;color:white;background:#082e60da;border-radius:24px;padding:7px 14px;pointer-events:none}b+b{left:auto;right:12px}
canvas{pointer-events:auto;touch-action:none;cursor:none}
#tool{position:absolute;top:0;left:0;width:clamp(140px,40%,300px);transform-origin:50% 0;pointer-events:none}
#tool img{position:static;height:auto}
.clean #tool,.busy output{display:none}.clean canvas{cursor:auto;touch-action:pan-y}
.controls{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}button{background:#124fe2;color:white;border:0;border-radius:32px;padding:13px 20px;font:inherit;cursor:pointer}#reset{color:#082e60;background:white}
@media(max-height:520px){#story{min-height:670px}#stage{min-height:335px;padding:8px 4%;gap:6px}.copy{font-size:13px}h2{font-size:21px}#window{height:55svh}#story.polish{min-height:0}}
@media(prefers-reduced-motion:reduce){#story,#stage{position:relative;height:auto;min-height:0}#mop,#foam{display:none}}
`
