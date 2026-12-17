'use client'
import {useState,useRef,useEffect,type CSSProperties} from 'react'
import {brief,draft,parseBatch,tones,stages,type Proposal} from './concepts'
import s from './ConceptReview.module.css'

type Props={initial?:string;insert?:(text:string)=>void;disabled?:boolean}
export function ConceptReview({initial,insert,disabled}:Props){
 const dialog=useRef<HTMLDialogElement>(null)
 const [items,set]=useState<Proposal[]>(()=>initial?parseBatch(initial):[])
 const [q,search]=useState(''),[id,pick]=useState(0),[filter,show]=useState('Alla'),[err,error]=useState(''),[dirty,change]=useState(false),[mobile,toggle]=useState(false)
 const fileToken=useRef(0)
 useEffect(()=>{if(!dirty)return;function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true}window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty])
 const list=items.filter(x=>(filter==='Alla'||x.stage===filter)&&[x.name,x.city,x.sector,x.fact].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
 const x=list.includes(items[id])?items[id]:list[0]
 const active=items.indexOf(x)
 function edit(values:Partial<Proposal>){if(filter!=='Alla')show('Alla')
  pick(active)
  set(rows=>rows.map((r,i)=>i===active?{...r,...values,stage:values.stage??'Bearbeta'}:r));change(true)}
 function download(){
  try{parseBatch(JSON.stringify({version:1,items}))}catch{error('Sparade inte. Fyll i alla designfält och kontrollera textlängden.');return}
  error('')
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,items})],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='Atlas-granskning.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),20000);change(false)
 }
 async function load(f:File){
  const token=++fileToken.current
  try{
   if(f.size>5000000)throw Error()
   const rows=parseBatch(await f.text())
   if(token!==fileToken.current||dirty&&!window.confirm('Ersätta osparade ändringar?'))return
   set(rows);pick(0);search('');show('Alla');error('');change(false)
  }catch{error('Kunde inte läsa filen. Välj en Atlas-fil i JSON-format med högst 20 unika företag och 5 MB.')}
 }
 const panel=<div className={s.root} onKeyDown={e=>e.stopPropagation()}>
 <div className={s.bar}><div><small>OMNIRA STUDIO　 /　 ATLAS</small><h2>Lokala designförslag</h2></div>
 <label className={s.file}>Öppna urval<input aria-label="Öppna urval" type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(f)}}/></label>
 {!!items.length&&<button type="button" onClick={download}>Spara granskning{dirty?' *':''}</button>}
 {insert&&<button type="button" onClick={()=>dialog.current?.close()}>Stäng</button>}</div>
 <p className={s.tip}>Privat arbetsyta · Inga mejl skickas. Spara som fil innan du lämnar sidan. Öppna filen igen för att fortsätta.</p>
 {err&&<p role="alert">{err}</p>}
 {!items.length?<p>Öppna en lokal Atlas-fil med företagskällor och designförslag. Underlaget importeras bara i den här vyn.</p>:<div className={s.grid}>
 <div className={s.side}>
 <div>{list.length} av {items.length} företag · {items.filter(i=>i.stage==='Vald').length} valda</div>
 <input aria-label="Sök företag" placeholder="Sök ort, företag, tjänst…" value={q} onChange={e=>search(e.target.value)}/>
 <select aria-label="Filtrera status" value={filter} onChange={e=>show(e.target.value)}>{['Alla',...stages].map(a=><option key={a}>{a}</option>)}</select>
 <div className={s.list}>{list.map(l=><button type="button" key={l.name} aria-pressed={l===x} onClick={()=>pick(items.indexOf(l))}><img src={l.photo} alt=""/><span>{l.name}<small>{l.city} · {l.stage}</small></span></button>)}</div>
 </div>
 {x&&<div className={s.main}>
 <div className={s.line}><b>{x.name} · {x.stage}</b><button type="button" onClick={()=>toggle(!mobile)}>{mobile?'Bred vy':'Mobilvy'}</button></div>
 <div className={s.frame} data-mobile={mobile}>
 <div className={s.hero} data-layout={x.layout} style={{'--base':tones[x.tone][0],'--accent':tones[x.tone][1]} as CSSProperties}>
 <img src={x.photo} alt={'AI-illustration för '+x.sector}/>
 <div className={s.copy}><b>{x.name}</b><small>{x.city}　 /　 {x.sector}</small><h3>{x.title}</h3><p>{x.body}</p><strong>{x.cta}　↗</strong></div>
 </div></div>
 <div className={s.meta}>Konceptbild med AI-motiv · Knapparna i skissen är illustrationer.</div>
 <p><b>Idé</b>　{x.idea.charAt(0).toUpperCase()+x.idea.slice(1)}.</p>
 <p><a href={x.source} target="_blank" rel="noreferrer noopener">Källa · {new URL(x.source).hostname} ↗</a>　{x.fact}.</p>
 {x.check&&<p><b>Före kontakt</b>　{x.check}</p>}
 <details><summary>Ändra design och mejl</summary>
 {([['title','Rubrik'],['body','Ingress'],['cta','Knapptext'],['idea','Interaktion']] as const).map(([field,label])=><label key={field}>{label}<input maxLength={350} value={x[field]} onChange={e=>edit({[field]:e.target.value,...(field==='idea'&&x.draft===draft(x)?{draft:draft({...x,idea:e.target.value})}:{})})}/></label>)}
 <label>Palett<select value={x.tone} onChange={e=>edit({tone:e.target.value as Proposal['tone']})}>{Object.keys(tones).map(t=><option key={t}>{t}</option>)}</select></label>
 <label>Layout<select value={x.layout} onChange={e=>edit({layout:+e.target.value})}>{['Delad','Porträtt','Helskärm'].map((t,i)=><option key={t} value={i}>{t}</option>)}</select></label>
 <label>Mejlutkast · En idé för {x.name}<textarea rows={9} maxLength={3500} value={x.draft} onChange={e=>edit({draft:e.target.value})}/></label>
 <small>Kontrollera företagsform, mottagare, tidigare kontakt och bildbilaga före separat beslut om utskick.</small>
 </details>
 <label>Din kommentar<textarea rows={2} maxLength={3500} value={x.note} onChange={e=>edit({note:e.target.value})} placeholder="Vad vill du justera?"/></label>
 <div className={s.actions}>{stages.map(a=><button type="button" key={a} aria-pressed={x.stage===a} disabled={a==='Vald'&&[x.title,x.body,x.cta,x.idea,x.draft].some(t=>!t.trim())} onClick={()=>edit({stage:a})}>{a}</button>)}
 <button type="button" onClick={()=>pick(items.indexOf(list[(list.indexOf(x)+1)%list.length]))}>Nästa →</button></div>
 {x.stage==='Vald'&&(insert?<button type="button" disabled={disabled} onClick={()=>{insert(brief(x));dialog.current?.close()}}>Lägg i Atlas utkast</button>:<details><summary>Bygginstruktion till Atlas</summary><p>{brief(x)}</p></details>)}
 </div>}</div>}
 </div>
 return insert?<><button type="button" disabled={disabled} onClick={()=>dialog.current?.showModal()}>Designförslag</button><dialog className={s.dialog} ref={dialog} aria-label="Lokala designförslag">{panel}</dialog></>:panel
}
