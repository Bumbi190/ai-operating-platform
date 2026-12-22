import type { WebsiteArtifact } from './types'
import type { Scene } from './effects/scene'
import { insertScene } from './effects/scene'
import { renderPreviewDocument } from './preview-runtime'

export const widths = [320, 390, 1440] as const
export const checks = {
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
export type Result = {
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
async function run(){
 const sheet=document.querySelector('head style#__atlas_responsive')?.sheet
 for(const img of document.images)img.loading='eager'
 await Promise.all([...document.images].map(img=>img.decode().catch(()=>{})))
 await document.fonts.ready
 const freeze=document.createElement('style')
 freeze.textContent='*,*::before,*::after{animation:none!important;transition:none!important}'
 document.head.append(freeze)
 if(sheet)sheet.disabled=true
 const before=inspect()
 if(sheet)sheet.disabled=false
 const remaining=inspect()
 parent.postMessage({...cfg,type:'atlas-design-report',width:innerWidth,remaining,fixed:before.filter(i=>!remaining.includes(i))},'*')
}
window.addEventListener('load',run,{once:true})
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
    const frame = document.createElement('iframe'),
      token = crypto.randomUUID()
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.referrerPolicy = 'no-referrer'
    frame.title = 'Atlas layoutkontroll'
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText =
      'position:fixed;left:0;top:0;opacity:0;pointer-events:none;border:0;max-width:none;width:' +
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
      finish({ page, width, remaining: d.remaining, fixed: d.fixed })
    }
    if (signal.aborted) return fail()
    signal.addEventListener('abort', fail, { once: true })
    window.addEventListener('message', receive)
    try {
      frame.srcdoc = reviewDocument(artifact, page, token, scene)
      document.body.append(frame)
    } catch {
      fail()
    }
  })
}
