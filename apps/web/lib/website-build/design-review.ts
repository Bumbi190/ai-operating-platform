import type { WebsiteArtifact } from './types'
import type { Scene } from './effects/scene'
import { insertScene } from './effects/scene'
import { renderPreviewDocument } from './preview-runtime'

export const widths = [320, 390, 1440] as const
export const checks = {
  jank: 'Ojämn rullning',
  pixels: 'För stor avkodad bildyta',
  nodes: 'För många element',
  weight: 'För stort sidpaket',
  overflow: 'Sidan går utanför skärmen',
  clipped: 'Text eller knapp klipps',
  small: 'Brödtext under 14 px',
  tap: 'Liten tryckyta',
  heading: 'Saknar synlig huvudrubrik',
  contrast: 'Låg textkontrast på enfärgad bakgrund',
  image: 'Bild saknas eller saknar alt-attribut',
  label: 'Kontroll utan namn',
}
export type Issue = keyof typeof checks
export type Timing = {
  p95: number
  slow: number
  worst: number
  frames: number
}
export type Metrics = {
  before: Timing
  after: Timing
  pixels: number
  nodes: number
  bytes: number
}
export function performanceIssues(m: Metrics, width: number): Issue[] {
  const problems: Issue[] = []
  const mobile = width <= 600
  if (
    m.after.p95 > 50 ||
    m.after.slow / m.after.frames > 0.2 ||
    m.after.worst > 200
  )
    problems.push('jank')
  if (m.pixels > (mobile ? 12000000 : 24000000)) problems.push('pixels')
  if (m.nodes > 1500) problems.push('nodes')
  if (m.bytes > (mobile ? 3000000 : 5000000)) problems.push('weight')
  return problems
}
function validMetrics(m: Metrics) {
  return (
    m &&
    [m.before, m.after].every(
      (v) =>
        v &&
        v.frames === 24 &&
        Number.isInteger(v.slow) &&
        v.slow >= 0 &&
        v.slow <= v.frames &&
        Number.isFinite(v.p95) &&
        v.p95 > 0 &&
        Number.isFinite(v.worst) &&
        v.worst >= v.p95,
    ) &&
    [m.pixels, m.nodes, m.bytes].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) &&
    m.bytes > 0 &&
    m.nodes > 0
  )
}
export type Result = {
  metrics?: Metrics
  page: string
  width: number
  remaining: Issue[]
  fixed: Issue[]
  failed?: boolean
}

// Only trusted code runs in the isolated measurement document. No DOM access from parent.
const probe = String.raw`(()=>{
const cfg=JSON.parse(document.getElementById('__atlas_config').textContent).preview
function lum(value){
 const rgb=value.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
 if(!rgb)return null
 return rgb.slice(1).reduce((sum,c,i)=>{const x=Number(c)/255;return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)},0)
}
function inspect(){
 const issues=new Set()
 const doc=document.documentElement
 if(doc.scrollWidth>doc.clientWidth+1)issues.add('overflow')
 let heading=false
 for(const el of document.querySelectorAll('h1,h2,h3,p,button,a[href],input,select,textarea,img')){
  const b=el.getBoundingClientRect()
  if(!b.width||!b.height)continue
  const css=getComputedStyle(el)
  if(css.visibility!=='visible'||css.opacity==='0')continue
  if(el.matches('h1')&&el.textContent.trim())heading=true
  if(el.matches('img')){
    if(!el.hasAttribute('alt')||!el.naturalWidth)issues.add('image')
    continue
  }
  if(el.matches('button,input,textarea,select,a')){
   if(!el.textContent.trim()&&!el.labels?.length&&!el.getAttribute('aria-label')?.trim()&&!el.getAttribute('aria-labelledby')&&!el.querySelector('img[alt]:not([alt=""])')&&!el.matches('input[type=submit],input[type=reset]'))issues.add('label')
   if(innerWidth<=600&&!el.matches('input[type=checkbox],input[type=radio],input[type=range]')&&!(el.matches('a')&&css.display==='inline'&&!el.closest('nav'))&&Math.min(b.width,b.height)<24)issues.add('tap')
  }
  if(el.matches('input,textarea,select')||!el.textContent.trim())continue
  if((['hidden','clip'].includes(css.overflowX)&&el.scrollWidth>el.clientWidth+2&&el.clientWidth)||(['hidden','clip'].includes(css.overflowY)&&el.scrollHeight>el.clientHeight+2&&el.clientHeight))issues.add('clipped')
  const size=parseFloat(css.fontSize)
  if(el.matches('p')&&size<14)issues.add('small')
  let bg=null
  for(let a=el;a;a=a.parentElement){
   const style=getComputedStyle(a)
   if(style.backgroundImage!=='none'||style.opacity!=='1')break
   if(style.backgroundColor==='rgba(0, 0, 0, 0)')continue
   bg=lum(style.backgroundColor);break
  }
  const fg=lum(css.color)
  if(bg!==null&&fg!==null&&(Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)<(size>=24||size>=18.67&&Number(css.fontWeight)>=700?3:4.5))issues.add('contrast')
 }
 if(!heading)issues.add('heading')
 return [...issues]
}
// Sample a warmed page, including scroll handlers. This is a local lab measurement.
async function sample(){
 const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve))
 const top=document.scrollingElement
 const range=Math.max(0,top.scrollHeight-innerHeight)
 const move=y=>scrollTo({top:y,behavior:'instant'})
 move(0)
 await tick()
 let start=await tick(),moved=false
 const times=[]
 for(let i=1;i<=24;i++){
   move(range*(1-Math.abs(1-i/12)))
   const next=await tick()
   if(scrollY>0)moved=true
   times.push(next-start)
   start=next
 }
 move(0)
 if(range>1&&!moved)throw Error('Scroll unavailable')
 times.sort((a,b)=>a-b)
 return {frames:times.length,p95:times[22],worst:times[23],slow:times.filter(t=>t>34).length}
}
async function run(){
 const sheet=document.querySelector('head style#__atlas_responsive')?.sheet
 for(const img of document.images)img.loading='eager'
 await Promise.all([...document.images].map(img=>img.decode().catch(()=>{})))
 await document.fonts.ready
 const speed=document.querySelector('head style#__atlas_speed')?.sheet
 if(speed)speed.disabled=true
 const baseline=await sample()
 if(speed)speed.disabled=false
 const after=await sample()
 const pixels=Array.from(document.images).reduce((sum,img)=>sum+img.naturalWidth*img.naturalHeight,0)
 const metrics={before:baseline,after,pixels,nodes:document.body.getElementsByTagName('*').length}
 const freeze=document.createElement('style')
 freeze.textContent='*,*::before,*::after{animation:none!important;transition:none!important}'
 document.head.append(freeze)
 if(sheet)sheet.disabled=true
 const before=inspect()
 if(sheet)sheet.disabled=false
 const remaining=inspect()
 parent.postMessage({...cfg,type:'atlas-design-report',width:innerWidth,metrics,remaining,fixed:before.filter(i=>!remaining.includes(i))},'*')
}
window.addEventListener('load',()=>run().catch(()=>parent.postMessage({...cfg,type:'atlas-design-report',width:innerWidth},'*')),{once:true})
})()`

export function reviewDocument(
  artifact: WebsiteArtifact,
  key: string,
  token: string,
  scene: Scene | null,
) {
  const original = renderPreviewDocument(artifact, key, token)
  const html =
    scene && key === 'index' ? insertScene(original, scene) : original
  const nonce = original.match(/<script nonce="([a-f0-9]{48})">/)?.[1]
  if (!nonce) throw Error('Missing audit nonce')
  return html.replace(
    '</body>',
    () => '<script nonce="' + nonce + '">' + probe + '</script></body>',
  )
}

export function reviewPage(
  artifact: WebsiteArtifact,
  page: string,
  width: number,
  scene: Scene | null,
  signal: AbortSignal,
): Promise<Result> {
  return new Promise((resolve) => {
    let bytes = 0
    const frame = document.createElement('iframe'),
      token = crypto.randomUUID()
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.referrerPolicy = 'no-referrer'
    frame.title = 'Atlas layoutkontroll'
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText =
      'position:fixed;left:0;top:0;opacity:0.001;pointer-events:none;border:0;max-width:none;width:' +
      width +
      'px;height:' +
      (width === 320 ? 640 : width === 390 ? 844 : 900) +
      'px'
    const fail = () =>
      finish({ page, width, fixed: [], remaining: [], failed: true })
    const timer = setTimeout(fail, 8000)
    function finish(result: Result) {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', fail)
      frame.remove()
      resolve(result)
    }
    function receive(e: MessageEvent) {
      const d = e.data
      if (
        e.source !== frame.contentWindow ||
        d?.type !== 'atlas-design-report' ||
        d.token !== token ||
        d.pageKey !== page ||
        d.artifactHash !== artifact.sha256 ||
        d.width !== width
      )
        return
      if (
        ![d.remaining, d.fixed].every(
          (v) =>
            Array.isArray(v) &&
            v.every((k) => typeof k === 'string' && Object.hasOwn(checks, k)),
        )
      )
        return fail()
      const metrics = { ...d.metrics, bytes }
      if (!validMetrics(metrics)) return fail()
      const problems = performanceIssues(metrics, width)
      finish({
        page,
        width,
        metrics,
        remaining: [...d.remaining, ...problems],
        fixed: d.fixed,
      })
    }
    if (signal.aborted) return fail()
    signal.addEventListener('abort', fail, { once: true })
    window.addEventListener('message', receive)
    try {
      const html = reviewDocument(artifact, page, token, scene)
      bytes = new TextEncoder().encode(html).length
      frame.srcdoc = html
      document.body.append(frame)
    } catch {
      fail()
    }
  })
}
