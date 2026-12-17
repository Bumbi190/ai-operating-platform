'use client'

import {useRef, useState} from 'react'
import {appendEffect, effects, keyframes, stylesheet, type Effect} from '@/lib/website-build/studio/effects'
import {StudioModel} from './StudioModel'
import styles from './StudioEffects.module.css'

import type {StudioScope} from '@/lib/website-build/studio/local-showroom'
type Props = {scope?:StudioScope;value: string; disabled: boolean; onChange: (text: string) => void}

export function StudioEffects({scope,value, disabled, onChange}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [effect, select] = useState<Effect>(effects[0])
  const [progress, seek] = useState(45)
  const [model, setModel] = useState(false)
  const css = stylesheet(effect)
  const motion = {
    animationName: 'os-' + effect.id,
    animationDelay: '-' + progress / 100 + 's',
    animationTimingFunction: effect.id === 'jump' ? 'ease-in-out' : 'linear',
  }
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled}
      onClick={() => dialog.current?.showModal()}>Effekter</button>
    <dialog data-showroom={model} onClose={()=>setModel(false)} ref={dialog} className={styles.library} aria-label="Effektbibliotek">
      <style>{keyframes(effect)}</style>
      <header>{model ? <button type="button" onClick={()=>setModel(false)}>← Effekter</button> : <strong>Effektbibliotek</strong>}
        {model && <strong>Showroom</strong>}
        <button type="button" onClick={() => dialog.current?.close()}>Stäng</button>
      </header>
      {!model && <div className={styles.options}>
        {effects.map(item => <button key={item.id} type="button" aria-pressed={!model && effect.id === item.id}
          onClick={() => {setModel(false); select(item)}}>{item.title}</button>)}
        <button type="button" aria-pressed={model} onClick={()=>setModel(true)}>3D-modell · GLB</button>
      </div>}
      {model ? <StudioModel key={JSON.stringify(scope)} scope={scope} value={value} disabled={disabled} onChange={text=>{
        onChange(text)
        dialog.current?.close()
      }}/> : <>
      <div className={styles.stage} aria-hidden="true">
        {effect.id === 'fill'
          ? <div className={styles.cup}><div className={styles.coffee} style={motion}/></div>
          : <div className={styles[effect.id]} style={motion}>{effect.id === 'travel' ? 'O / S' : ''}</div>}
      </div>
      <label>Förlopp · {progress} %
        <input type="range" min="0" max="100" value={progress}
          onChange={event => seek(Number(event.target.value))}/>
      </label>
      <p>{effect.description}</p>
      <details><summary>Visa CSS för kundprojekt</summary>
        <textarea readOnly aria-label="CSS för effekten" rows={6} value={css} onFocus={e => e.currentTarget.select()}/>
      </details>
      <button className={styles.add} type="button" disabled={disabled || value.includes(css)}
        onClick={() => {onChange(appendEffect(value, effect)); dialog.current?.close()}}>
        {value.includes(css) ? 'Finns i utkastet' : 'Lägg till i utkast'}
      </button>
      </>}
    </dialog>
  </>
}
