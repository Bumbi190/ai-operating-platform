'use client'

import {useRef,useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {INDUSTRIES,PROGRESS_STATES,WEEKLY_LIMIT,parseWeeklyAction,parseWeeklyHistory,type WeeklyAction,type WeeklyLead,type WeeklyLeadInput,type WeeklyView,type ProgressStatus,type Assignee,type WeeklyHistory} from '@/lib/vimelo-sales/weekly-leads.mjs'
import styles from './VimeloWeeklyLeads.module.css'

type Result={state:'disabled'|'unavailable'}|{state:'ready';view:WeeklyView}
const empty=():WeeklyLeadInput=>({companyName:'',orgnr:'',websiteUrl:'',sourceUrl:'',industry:'',observation:'',legalEntityConfirmed:false})
const labels:Record<string,string>={added:'Företaget är sparat i veckans lista.',saved:'Granskningsstatus sparad.',unchanged:'Statusen är redan sparad.',duplicate:'Möjlig dubblett: organisationsnummer, namn eller domän finns redan i VIMELOs veckoregister.',full:'Veckans fem platser är fyllda. Genomgångna företag frigör inte en ny plats.',conflict:'Statusen ändrades sedan du öppnade sidan. Uppdaterar listan.',invalid:'Kontrollera aktiebolag, organisationsnummer, källa och uppgifter.',not_found:'Åtgärden är inte tillgänglig.',disabled:'Veckoregistret är inte aktiverat.',unavailable:'Kunde inte bekräfta sparningen. Uppdaterar listan innan ett nytt försök.'}
const industry=(id:string)=>INDUSTRIES.find(([key])=>key===id)?.[1]??id
const orgnr=(s:string)=>s.slice(0,6)+'-'+s.slice(6)
const mondayRange=(s:string)=>{
 const begin=new Date(s+'T00:00:00Z'),end=new Date(begin);end.setUTCDate(end.getUTCDate()+6)
 const format=(d:Date)=>d.toLocaleDateString('sv-SE',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'})
 return format(begin)+' – '+format(end)
}
const stage=(id:ProgressStatus)=>PROGRESS_STATES.find(([key])=>key===id)?.[1]??id
const responsible=(v:Assignee)=>v==='collaborator'?'Samarbetspartner':v==='owner'?'Projektägare':'Ej tilldelat'
const stamp=(v:string)=>new Date(v).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short',timeStyle:'short'})
const eventKind={added:'Tillagt',progress:'Arbetssteg',review:'Markering som genomgånget',reopen:'Återöppnat'}
function LeadCard({lead,busy,review,progress,guest,canAssignGuest}:{guest:boolean;canAssignGuest:boolean;lead:WeeklyLead;busy:boolean;review:(l:WeeklyLead)=>void;progress:(a:WeeklyAction)=>void}){
 const done=lead.reviewedAt!==null
 const [status,setStatus]=useState<ProgressStatus>(lead.status),[assignee,setAssignee]=useState<Assignee>(lead.assignee)
 const [note,setNote]=useState(''),[nextAction,setNextAction]=useState(lead.nextAction)
 const [history,setHistory]=useState<WeeklyHistory|null>(null),[historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState('')
 const historyLock=useRef(false)
 async function getHistory(before:number|null){
  if(historyLock.current)return
  historyLock.current=true;setHistoryBusy(true);setHistoryError('')
  try{
   const url='/api/vimelo/weekly-leads/history?id='+encodeURIComponent(lead.id)+(before===null?'':'&before='+before)
   const response=guest?await fetch('/api/vimelo-workspace/weekly-leads/history',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({id:lead.id,before})}):await fetch(url,{cache:'no-store'}),row=response.ok?parseWeeklyHistory(await response.json(),lead.id,before):null
   if(!row)throw new Error('unavailable')
   if(before===null)setHistory(row)
   else setHistory(old=>old&&old.nextBefore===before?{...row,events:[...old.events,...row.events]}:row)
  }catch{setHistoryError('Kunde inte läsa historiken. Prova igen.')}
  finally{historyLock.current=false;setHistoryBusy(false)}
 }
 return <li className={styles.card} data-done={done?'true':'false'}>
  <div className={styles.cardTop}><span className={styles.slot}>Företag {lead.slot} · {industry(lead.industry)}</span><span className={styles.badge} data-done={done?'true':'false'}>{done?'Genomgånget':'Att gå igenom'}</span></div>
  <h3>{lead.companyName}</h3>
  <p className={styles.meta}>{orgnr(lead.orgnr)} · Vecka från {lead.weekStart}</p>
  <p className={styles.observation}>{lead.observation}</p>
  <div className={styles.sources}>
    <a target="_blank" rel="noopener noreferrer" href={lead.sourceUrl}>Källa ↗</a>
    {lead.websiteUrl?<a target="_blank" rel="noopener noreferrer" href={lead.websiteUrl}>Webbplats ↗</a>:<span>Ingen verifierad webbadress uppgiven</span>}
  </div>
  <p className={styles.meta}>Manuellt källgranskad · inte automatiskt kontaktgodkänd</p>
  <dl className={styles.leadState}><div><dt>Arbetssteg</dt><dd>{stage(lead.status)}</dd></div><div><dt>Ansvarig</dt><dd>{responsible(lead.assignee)}</dd></div><div><dt>Nästa åtgärd</dt><dd>{lead.nextAction||'Inte angiven'}</dd></div></dl>
  <details className={styles.leadDetails}><summary>Dokumentera ett steg</summary>
   <form className={styles.stepForm} onSubmit={e=>{e.preventDefault();progress({action:'progress',id:lead.id,expectedVersion:lead.version,status,note,nextAction,assignee})}}>
    <label>Arbetssteg<select aria-label="Arbetssteg" value={status} onChange={e=>setStatus(e.target.value as ProgressStatus)}>{PROGRESS_STATES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label>Ansvarig<select aria-label="Ansvarig" value={assignee} onChange={e=>setAssignee(e.target.value as Assignee)}><option value="unassigned">Ej tilldelat</option><option value="owner">Projektägare</option>{canAssignGuest&&<option value="collaborator">Samarbetspartner</option>}</select></label>
    <label>Vad hände?*<textarea aria-label="Vad hände?*" value={note} onChange={e=>setNote(e.target.value)} required maxLength={500} placeholder="Kort företagsrelaterad notering, inga personuppgifter"/></label>
    <label>Nästa åtgärd<textarea aria-label="Nästa åtgärd" value={nextAction} onChange={e=>setNextAction(e.target.value)} maxLength={250} placeholder="Vad behöver göras härnäst?"/></label>
    <p className={styles.meta}>Fler ansvariga kräver en verifierad, separat VIMELO-behörighet. Kontaktsteg dokumenteras manuellt; inget skickas här.</p>
    <button className={styles.primary} type="submit" disabled={busy||!note.trim()}>Spara arbetssteget</button>
   </form>
  </details>
  <details className={styles.leadDetails} onToggle={e=>{if(e.currentTarget.open&&!history&&!historyBusy&&!historyError)void getHistory(null)}}><summary>Aktivitetslogg</summary>
   <div aria-live="polite">
   {historyBusy&&!history?<p className={styles.meta}>Läser sparade steg…</p>:null}
   {historyError?<p className={styles.meta}>{historyError} <button type="button" className={styles.action} disabled={historyBusy} onClick={()=>void getHistory(history?.nextBefore??null)}>Försök igen</button></p>:null}
   {history?<><ol className={styles.events}>{history.events.map(event=><li key={event.version}>
     <div><strong>{eventKind[event.kind]} · {stage(event.status)}</strong><small>{stamp(event.occurredAt)} · {event.actorRole==='scoped_member'?'Samarbetspartner':event.actorRole==='owner'?'Projektägare':'Tidigare projektägare'}</small></div>
     {event.note?<p>{event.note}</p>:null}
     <small>Ansvarig: {responsible(event.assignee)} · {event.reviewed?'Genomgånget':'Öppet'}</small>
     {event.nextAction?<p>Nästa: {event.nextAction}</p>:null}
    </li>)}</ol>
    {history.events.length===0?<p className={styles.meta}>Inga sparade arbetssteg.</p>:null}
    {history.nextBefore!==null?<button className={styles.action} type="button" disabled={historyBusy} onClick={()=>void getHistory(history.nextBefore)}>Visa tidigare steg</button>:null}
   </>:null}
   </div>
  </details>
  <button type="button" className={styles.action} disabled={busy} onClick={()=>review(lead)}>{done?'Återöppna genomgång':'✓ Markera genomgånget'}</button>
 </li>
}
export function VimeloWeeklyLeads({result,guest=false,canAssignGuest=false}:{result:Result;guest?:boolean;canAssignGuest?:boolean}){
 const router=useRouter()
 const [form,setForm]=useState(empty)
 const [busy,setBusy]=useState(false)
 const [refreshing,startTransition]=useTransition()
 const [message,setMessage]=useState('')
 const lock=useRef(false)
 const pending=busy||refreshing
 function refresh(){startTransition(()=>router.refresh())}
 async function submit(action:WeeklyAction){
  if(lock.current||pending)return
  const parsed=parseWeeklyAction(action)
  if(!parsed||guest&&parsed.action==='add'){setMessage(labels.invalid);return}
  lock.current=true;setBusy(true);setMessage('')
  try{
   const r=await fetch(guest?'/api/vimelo-workspace/weekly-leads':'/api/vimelo/weekly-leads',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(parsed)})
   const value:unknown=await r.json()
   const status=value&&typeof value==='object'&&'status' in value&&typeof value.status==='string'?value.status:'unavailable'
   setMessage(labels[status]??labels.unavailable)
   if(r.ok&&status==='added')setForm(empty())
  }catch{setMessage(labels.unavailable)}
  finally{lock.current=false;setBusy(false);refresh()}
 }
 const review=(lead:WeeklyLead)=>void submit({action:'review',id:lead.id,reviewed:lead.reviewedAt===null,expectedVersion:lead.version})
 const field=<K extends keyof WeeklyLeadInput>(name:K,value:WeeklyLeadInput[K])=>setForm(old=>({...old,[name]:value}))
 return <section className={styles.shell} aria-label="VIMELO veckoleads">
  <header className={styles.hero}><p className={styles.eyebrow}>VIMELO · SÄLJFÖRBEREDELSE</p><h1>Veckans fem företag</h1>
   <p>En egen arbetslista för VIMELO. Granska fem nya företag per vecka; det som inte är färdigt följer med till nästa vecka.</p>
   <div className={styles.notice}><strong>Manuellt källunderlag</strong><span>Automatisk företagsupptäckt är inte ansluten. Dokumentera research, nästa åtgärd och genomgång. Ingen automatisk kontakt, utskick eller CRM-post skapas här.</span></div>
  </header>
  {result.state!=='ready'?<div className={styles.panel} role="status"><h2>{result.state==='disabled'?'Veckoregistret är inte aktiverat':'Veckoregistret kunde inte läsas'}</h2><p>Inga antal eller företag visas innan riktiga uppgifter kan verifieras. Inga testföretag fyller listan.</p><button className={styles.action} disabled={refreshing} type="button" onClick={refresh}>Uppdatera</button></div>:<>
  <article className={styles.panel}>
   <p className={styles.eyebrow}>{mondayRange(result.view.weekStart)} · svensk tid</p>
   <div className={styles.metrics}>
    <div><small>Inlagda denna vecka</small><strong>{result.view.current.length}<span> / {WEEKLY_LIMIT}</span></strong></div>
    <div><small>Genomgångna denna vecka</small><strong>{result.view.current.filter(x=>x.reviewedAt!==null).length}<span> / {WEEKLY_LIMIT}</span></strong></div>
    <div><small>Kvar från tidigare veckor</small><strong>{result.view.carryoverCount}</strong></div>
   </div>
   <div className={styles.segments} aria-label="Fem platser, endast sparade företag räknas uppfyllda">
    {Array.from({length:WEEKLY_LIMIT},(_,i)=>{const entry=result.view.current.find(x=>x.slot===i+1);return <span key={i} data-state={!entry?'empty':entry.reviewedAt?'done':'open'} aria-hidden="true"/>})}
   </div><p className={styles.meta}>Veckomålet är fem nya företag. Genomgång betyder inte att kontakt tagits, att en affär skett eller att företaget har samtyckt.</p>
  </article>
  <p className={styles.feedback} aria-live="polite">{message}</p>
  <article className={styles.panel}><div className={styles.sectionHeader}><h2>Veckans arbetslista</h2><span className={styles.badge}>{result.view.current.length} av 5</span></div>
   {!result.view.current.length?<div className={styles.empty}><strong>Inga företag sparade denna vecka.</strong><p>Lägg in ett verkligt aktiebolag med kontrollerad offentlig källa. Listan fylls inte med påhittade leads.</p></div>:
     <ul className={styles.list}>{result.view.current.map(l=><LeadCard key={l.id+'-'+l.version} lead={l} busy={pending} review={review} progress={a=>void submit(a)} guest={guest} canAssignGuest={canAssignGuest}/>)}</ul>}
   {!guest&&<details className={styles.add} open={result.view.current.length===0?true:undefined}><summary>Lägg till ett källgranskat företag</summary>
    {result.view.current.length>=WEEKLY_LIMIT?<p>Veckans fem platser är fyllda.</p>:<form className={styles.form} onSubmit={e=>{e.preventDefault();void submit({action:'add',lead:form})}}>
     <p className={styles.meta}>Endast aktiebolag och företagsuppgifter, aldrig namn på privatpersoner, e-post eller telefonnummer. Källan hämtas inte automatiskt.</p>
     <label>Bolagsnamn (AB)*<input required maxLength={150} value={form.companyName} onChange={e=>field('companyName',e.target.value)}/></label>
     <label>Organisationsnummer*<input required maxLength={24} inputMode="text" value={form.orgnr} onChange={e=>field('orgnr',e.target.value)}/></label>
     <label>Webbplats (valfri)<input type="url" maxLength={500} value={form.websiteUrl} onChange={e=>field('websiteUrl',e.target.value)}/></label>
     <label>Offentlig källa (HTTPS)*<input required type="url" maxLength={500} value={form.sourceUrl} onChange={e=>field('sourceUrl',e.target.value)}/></label>
     <label>Bransch*<select aria-label="Bransch*" required value={form.industry} onChange={e=>field('industry',e.target.value)}><option value="">Välj bransch</option>{INDUSTRIES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
     <label>Vad ska vi gå igenom?*<textarea aria-label="Vad ska vi gå igenom?*" required maxLength={250} value={form.observation} onChange={e=>field('observation',e.target.value)} placeholder="Företagsrelaterad observation, utan personuppgifter"/></label>
     <label className={styles.checkbox}><input required type="checkbox" checked={form.legalEntityConfirmed} onChange={e=>field('legalEntityConfirmed',e.target.checked)}/> Jag har kontrollerat att det är ett aktiebolag och att källan gäller detta företag.</label>
     <button className={styles.primary} type="submit" disabled={pending||!form.legalEntityConfirmed}>Spara i veckans lista</button>
    </form>}
   </details>}
  </article>
  <article className={styles.panel}><div className={styles.sectionHeader}><h2>Att göra från tidigare veckor</h2><span className={styles.badge}>{result.view.carryoverCount}</span></div>
   {result.view.carryover.length?<ul className={styles.list}>{result.view.carryover.map(l=><LeadCard key={l.id+'-'+l.version} lead={l} busy={pending} review={review} progress={a=>void submit(a)} guest={guest} canAssignGuest={canAssignGuest}/>)}</ul>:<p className={styles.empty}>Inga tidigare öppna genomgångar.</p>}
   {result.view.carryoverCount>result.view.carryover.length?<p className={styles.meta}>Visar de {result.view.carryover.length} äldsta. Fler kvarvarande företag blir synliga när du går igenom dessa.</p>:null}
  </article>
  <article className={styles.panel}><h2>Senast genomgångna från tidigare veckor</h2>{result.view.history.length?<ul className={styles.list}>{result.view.history.map(l=><LeadCard key={l.id+'-'+l.version} lead={l} busy={pending} review={review} progress={a=>void submit(a)} guest={guest} canAssignGuest={canAssignGuest}/>)}</ul>:<p className={styles.empty}>Inga tidigare genomgångna företag.</p>}<p className={styles.meta}>Visar upp till 20 senaste. Äldre sparade företag förblir dubblettspärrade i VIMELOs eget register; annan varumärkeshistorik är inte verifierad.</p></article>
  </>}
 </section>
}
