'use client'

import {useEffect, useRef, useState} from 'react'
import {maxModelBytes, modelBrief} from '@/lib/website-build/studio/model-preview'
import {finishes,shots,lookBrief} from '@/lib/website-build/studio/showroom'
import type {createStage} from '@/lib/website-build/studio/model-stage'
import {cloudScene} from '@/lib/website-build/studio/cloud-showroom'
import {localScene,type LocalScene,type StudioScope} from '@/lib/website-build/studio/local-showroom'
import styles from './StudioEffects.module.css'

type Props = {scope?:StudioScope;value:string; disabled:boolean; onChange:(text:string)=>void}
type Stage = Awaited<ReturnType<typeof createStage>>

export function StudioModel({scope,value,disabled,onChange}:Props) {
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
  const [demo,setDemo]=useState<'car'|'bottle'>('car')
  const [slots,setSlots]=useState<string[]>([])
  const [slot,setSlot]=useState(0)
  const [looks,setLooks]=useState<number[]>([])
  const [shot,setShot]=useState(0)
  const [night,setNight]=useState(false)
  const [tour,setTour]=useState(false)
  const [present,setPresent]=useState(false)
  const [pending,setPending]=useState(false)
  const [notice,setNotice]=useState('')
  const restore=useRef<LocalScene|null>(null)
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
      setError(!file && demo==='car' ? 'Bilen kunde inte laddas. Kontrollera anslutningen och stödet för WebGL 2.' : file ? 'Kunde inte visa modellen. Prova en okomprimerad GLB 2.0 med inbäddade bilder eller kontrollera WebGL 2.' : 'Kunde inte öppna 3D-vyn. Kontrollera WebGL 2 och försök igen.')
    }
    node.addEventListener('webglcontextlost',fail)
    import('@/lib/website-build/studio/model-stage').then(async ({createStage})=>{
      if (signal.aborted) return
      const next=await createStage(node,file,signal,demo)
      if (signal.aborted) return next.dispose()
      stage.current=next
      setSlots(next.slots)
      const saved=restore.current
      const choices=next.slots.map((_,i)=>saved?.looks[i]??0)
      if(saved){
        choices.forEach((v,i)=>{if(v)next.changeMaterial(i,v)})
        next.light(saved.night)
        next.move(saved.shot,true)
        next.render(saved.turn,saved.zoom)
        restore.current=null
        setNotice('Sparad vy öppnad.')
      }
      setLooks(choices)
      setAnimated(next.animated)
      setState('ready')
    }).catch(fail)
    return ()=>{
      controller.abort()
      node.removeEventListener('webglcontextlost',fail)
      stage.current?.dispose()
      stage.current=null
    }
  },[file,retry,demo])

  useEffect(()=>{
    if (state==='ready') stage.current?.render(turn,zoom)
  },[state,turn,zoom])

  useEffect(()=>{
    if(!tour || state!=='ready') return
    const timer=window.setTimeout(()=>{
      if(shot===0) setTour(false)
      else {
        const next=(shot+1)%shots.length
        setShot(next)
        stage.current?.move(next)
      }
    },2450)
    return ()=>window.clearTimeout(timer)
  },[tour,shot,state])

  function camera(i:number) {
    setTour(false)
    setShot(i)
    stage.current?.move(i)
  }
  function open(next:File|null,kind:'car'|'bottle'='car',saved?:LocalScene) {
    if (next && (!/\.glb$/i.test(next.name) || next.size>maxModelBytes || !next.size)) {
      setError('Välj en GLB-fil på högst 20 MB.')
      return
    }
    setNotice('')
    restore.current=saved??null
    setNight(saved?.night??false)
    setDemo(kind)
    setState('loading')
    setSlot(0)
    setShot(saved?.shot??0)
    setSlots([])
    setTour(false)
    setError('')
    rotate(saved?.turn??(kind==='bottle'?18:0))
    setZoom(saved?.zoom??100)
    setScroll(false)
    setFile(next)
    reload(n=>n+1)
  }

  async function local(action:'save'|'load'|'delete',cloud=false){
    const store=cloud?cloudScene:localScene
    if(!scope || pending || disabled) return
    if(cloud && action==='save' && !window.confirm('Ladda upp modellen och vyn till ditt privata Omnira-projekt? Det ersätter projektets molnkopia. Inget publiceras.'))return
    if(cloud && action==='delete' && !window.confirm('Ta bort projektets privata molnkopia? Den lokala kopian behålls.'))return
    if(!cloud && action==='delete' && !window.confirm('Ta bort projektets lokala kopia från den här webbläsaren?'))return
    setPending(true)
    setNotice('')
    try {
      if(action==='load'){
        const saved=await store(scope)
        if(saved) open(saved.file,saved.demo,saved)
        else setNotice(cloud?'Ingen molnkopia för projektet.':'Ingen lokal kopia för projektet i den här webbläsaren.')
      } else {
        await store(scope,action==='delete'?null:{file,demo,turn,zoom,looks,shot,night})
        setNotice(cloud?(action==='delete'?'Molnkopian borttagen.':'Sparad privat i Omnira. Inget har publicerats.'):action==='delete'?'Lokal kopia borttagen.':'Projektets vy är sparad i den här webbläsaren.')
      }
    } catch {setNotice(cloud?'Kunde inte nå molnkopian. Kontrollera projektåtkomst och anslutning. Den lokala vyn finns kvar.':'Lokal lagring misslyckades. Kontrollera ledigt utrymme och webbläsarens inställningar.')}
    finally {setPending(false)}
  }

  const brief=(!file && demo==='bottle' ? 'Parfym · tjockt slipat glas, bärnstensfärgad vätska och räfflad kork med mässingsdetaljer.\n' : '')+modelBrief(turn,zoom,animated)+'\n'+lookBrief(shot,looks)+(night?'\nKvällsljus med varm kantbelysning.':'')
  const ready=state==='ready'
  return <section className={styles.model} data-present={present} aria-label="3D-förhandsvisning">
    <button type="button" disabled={!ready&&!present} aria-pressed={present}
      onClick={()=>setPresent(!present)}>{present?'Tillbaka till redigering':'Visa kundvy'}</button>
    <div className={styles.sources}>
      <button type="button" aria-pressed={!file&&demo==='car'} onClick={()=>open(null)}>Coupé</button>
      <button type="button" aria-pressed={!file&&demo==='bottle'} onClick={()=>open(null,'bottle')}>Parfym</button>
      <label className={styles.file}>Öppna GLB
        <input type="file" accept=".glb" onChange={event=>{
          const chosen=event.target.files?.[0]
          event.target.value=''
          if (chosen) open(chosen)
        }}/>
      </label>
    </div>
    <div className={styles.layout}>
    <div className={styles.left}>
    <div className={styles.viewport} data-perfume={!file&&demo==='bottle'} data-night={night} data-scroll={scroll} tabIndex={scroll?0:undefined}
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
    <p hidden={present} role="status">{ready ? (file?.name ?? (demo==='car'?'Car Concept · GT':'Ambre · Eau de parfum')) + (animated?' · Klipp 1':'') : state==='loading'?'Läser modell…':'Visning saknas'}</p>
    {!file && demo==='car' && <details><summary>Om bilmodellen</summary>
      <p><a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" target="_blank" rel="noreferrer">Car Concept</a> av Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH.
      {' '}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Komprimerad för webben med anpassat ljus och material. Logotyper tillhör Khronos Group.</p>
    </details>}
    {error && <p role="alert">{error}</p>}
    <div className={styles.actions}>
      <button type="button" disabled={!ready} aria-pressed={scroll} onClick={()=>{rotate(0);setScroll(!scroll)}}>
        {scroll?'Avsluta scroll':'Prova scroll'}
      </button>
      <button type="button" disabled={!ready} aria-pressed={night} onClick={()=>{
        stage.current?.light(!night)
        setNight(!night)
      }}>Kvällsljus</button>
      <button type="button" disabled={!ready} aria-pressed={tour} onClick={()=>{
        if(tour) {setTour(false);stage.current?.move(shot,true);return}
        rotate(0)
        setZoom(100)
        setScroll(false)
        const first=shot===1?2:1
        camera(first)
        setTour(true)
      }}>{tour?'Stoppa tur':'Spela visning'}</button>
    </div>
    </div>
    <div className={styles.controls}>
    <strong>Kameravy</strong>
    <div className={styles.views}>
      {shots.map((s,i)=><button type="button" key={s.name} disabled={!ready} aria-pressed={shot===i} onClick={()=>camera(i)}>{s.name}</button>)}
    </div>
    {ready && (slots.length ? <>
      <label>Material
        <select value={slot} onChange={e=>setSlot(Number(e.target.value))}>
          {slots.map((name,i)=><option key={i} value={i}>{i+1} · {name}</option>)}
        </select>
      </label>
      <div className={styles.swatches}>
        {finishes.map((f,i)=><button type="button" key={f.name} aria-label={f.name} title={f.name}
          aria-pressed={looks[slot]===i} onClick={()=>{
            stage.current?.changeMaterial(slot,i)
            setLooks(current=>current.map((x,j)=>j===slot?i:x))
          }}>
          <span style={{backgroundColor:f.color||undefined}}>{i===0?'↺':''}</span>
        </button>)}
      </div>
      <p>{finishes[looks[slot]??0].name} · {looks[slot]?'Återställ med ↺':'Ursprungligt material'}</p>
    </> : <p>Modellen saknar redigerbara standardmaterial.</p>)}
    <label>Vinkel · {turn}°
      <input type="range" min="0" max="360" value={turn} disabled={!ready||scroll} onChange={e=>rotate(+e.target.value)}/>
    </label>
    <label>Zoom · {zoom} %
      <input type="range" min="60" max="175" value={zoom} disabled={!ready} onChange={e=>setZoom(+e.target.value)}/>
    </label>
    </div>
    </div>
    {!present && <>
    <p>GLB med inbäddade bilder, högst 20 MB. Bara instruktionerna skickas med utkastet.</p>
    {scope && <>
      <p>En lokal kopia per projekt på den här enheten. Sparar du igen ersätts kopian. Använd bara en privat webbläsarprofil.</p>
      <div className={styles.actions}>
        <button type="button" disabled={disabled||pending||!ready||tour} onClick={()=>void local('save')}>Spara lokalt</button>
        <button type="button" disabled={disabled||pending||tour} onClick={()=>void local('load')}>Öppna sparad vy</button>
        <button type="button" disabled={disabled||pending} onClick={()=>void local('delete')}>Ta bort kopia</button>
      </div>
      <details>
        <summary>Privat molnkopia i Omnira</summary>
        <p>En kopia per projekt. Modellen och inställningarna laddas upp när du sparar. Inget visas på kundens webbplats.</p>
        <div className={styles.actions}>
          <button type="button" disabled={disabled||pending||!ready||tour} onClick={()=>void local('save',true)}>Spara i Omnira</button>
          <button type="button" disabled={disabled||pending||tour} onClick={()=>void local('load',true)}>Öppna molnkopia</button>
          <button type="button" disabled={disabled||pending} onClick={()=>void local('delete',true)}>Ta bort molnkopia</button>
        </div>
      </details>
      {pending && <p role="status">Arbetar med projektets kopia…</p>}
      {notice && <p role="status">{notice}</p>}
    </>}
    <button type="button" className={styles.add} disabled={disabled||!ready||value.includes(brief)}
      onClick={()=>onChange(value.trim()?value+'\n\n'+brief:brief)}>
      {value.includes(brief)?'Finns i utkastet':'Lägg till 3D-instruktioner'}
    </button>
    </>}
  </section>
}
