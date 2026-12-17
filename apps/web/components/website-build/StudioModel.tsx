'use client'

import {useEffect, useRef, useState} from 'react'
import {maxModelBytes, modelBrief} from '@/lib/website-build/studio/model-preview'
import type {createStage} from '@/lib/website-build/studio/model-stage'
import styles from './StudioEffects.module.css'

type Props = {value:string; disabled:boolean; onChange:(text:string)=>void}
type Stage = Awaited<ReturnType<typeof createStage>>

export function StudioModel({value,disabled,onChange}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const stage=useRef<Stage | null>(null)
  const drag=useRef<{x:number;angle:number} | null>(null)
  const [file,setFile]=useState<File|null>(null)
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading')
  const [error,setError]=useState('')
  const [turn,rotate]=useState(0)
  const [zoom,setZoom]=useState(100)
  const [animated,setAnimated]=useState(false)
  const [scroll,setScroll]=useState(false)
  const [retry,reload]=useState(0)

  useEffect(()=>{
    const controller=new AbortController()
    const {signal}=controller
    const node=canvas.current!
    setState('loading')
    setAnimated(false)
    function fail() {
      if (signal.aborted) return
      setState('error')
      setError(file ? 'Kunde inte visa modellen. Prova en okomprimerad GLB 2.0 med inbäddade bilder eller kontrollera WebGL 2.' : '3D-visningen kräver WebGL 2. Prova en annan webbläsare.')
    }
    node.addEventListener('webglcontextlost',fail)
    import('@/lib/website-build/studio/model-stage').then(async ({createStage})=>{
      if (signal.aborted) return
      const next=await createStage(node,file,signal)
      if (signal.aborted) return next.dispose()
      stage.current=next
      setAnimated(next.animated)
      setState('ready')
    }).catch(fail)
    return ()=>{
      controller.abort()
      node.removeEventListener('webglcontextlost',fail)
      stage.current?.dispose()
      stage.current=null
    }
  },[file,retry])

  useEffect(()=>{
    if (state==='ready') stage.current?.render(turn,zoom)
  },[state,turn,zoom])

  function open(next:File|null) {
    if (next && (!/\.glb$/i.test(next.name) || next.size>maxModelBytes || !next.size)) {
      setError('Välj en GLB-fil på högst 20 MB.')
      return
    }
    setError('')
    rotate(0)
    setZoom(100)
    setScroll(false)
    setFile(next)
    reload(n=>n+1)
  }

  const brief=modelBrief(turn,zoom,animated)
  const ready=state==='ready'
  return <section className={styles.model} aria-label="3D-förhandsvisning">
    <label className={styles.file}>Öppna GLB · högst 20 MB
      <input type="file" accept=".glb" onChange={event=>{
        const chosen=event.target.files?.[0]
        event.target.value=''
        if (chosen) open(chosen)
      }}/>
    </label>
    <p>Välj en betrodd GLB med inbäddade texturer. Filen stannar i webbläsaren tills du stänger vyn.</p>
    <div className={styles.viewport} data-scroll={scroll} tabIndex={scroll?0:undefined}
      aria-label={scroll?'Skrolla här för ett helt varv':'Modellvy'}
      onScroll={event=>{
        const el=event.currentTarget
        if (scroll && el.scrollHeight>el.clientHeight)
          rotate(Math.max(0,Math.min(360,Math.round(360*el.scrollTop/(el.scrollHeight-el.clientHeight)))))
      }}>
      <canvas key={retry} ref={canvas} aria-label="3D-modell" style={{visibility:ready?'visible':'hidden'}}
        onPointerDown={e=>{
          if (!ready || scroll || !e.isPrimary) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current={x:e.clientX,angle:turn}
        }}
        onLostPointerCapture={()=>{drag.current=null}}
        onPointerMove={e=>{
          const start=drag.current
          if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return
          const degrees=start.angle+Math.round((e.clientX-start.x)*360/e.currentTarget.clientWidth)
          rotate((degrees%360+360)%360)
        }}/>
      {scroll && <div className={styles.distance} aria-hidden="true"/>}
    </div>
    {scroll && <p>Skrolla i modellrutan för att vrida ett varv.</p>}
    <p role="status">{ready ? (file?.name ?? 'Provmodell · Parfym') + (animated?' · Klipp 1':'') : state==='loading'?'Läser modell…':'Visning saknas'}</p>
    {error && <p role="alert">{error}</p>}
    <div className={styles.options}>
      <button type="button" disabled={!ready} aria-pressed={scroll} onClick={()=>{rotate(0);setScroll(!scroll)}}>
        {scroll?'Avsluta scroll':'Prova scroll'}
      </button>
      <button type="button" onClick={()=>open(null)}>Visa provflaska</button>
    </div>
    <label>Vinkel · {turn}°
      <input type="range" min="0" max="360" value={turn} disabled={!ready||scroll} onChange={e=>rotate(+e.target.value)}/>
    </label>
    <label>Zoom · {zoom} %
      <input type="range" min="60" max="175" value={zoom} disabled={!ready} onChange={e=>setZoom(+e.target.value)}/>
    </label>
    <p>Enbart visningsinstruktionerna läggs till i utkastet. Filen följer inte med.</p>
    <button type="button" className={styles.add} disabled={disabled||!ready||value.includes(brief)}
      onClick={()=>onChange(value.trim()?value+'\n\n'+brief:brief)}>
      {value.includes(brief)?'Finns i utkastet':'Lägg till 3D-instruktioner'}
    </button>
  </section>
}
