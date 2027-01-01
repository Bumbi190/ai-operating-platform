'use client'
import {useState} from 'react'
import {useRouter} from 'next/navigation'
export function VimeloSeatManager({member,canInvite}:{canInvite:boolean;member:{id:string;displayName:string}|null}){
 const router=useRouter()
 const [email,setEmail]=useState(''),[name,setName]=useState(''),[confirm,setConfirm]=useState(false)
 const [link,setLink]=useState(''),[expires,setExpires]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 async function issue(){
  if(!canInvite||!confirm||busy)return
  setBusy(true);setLink('');setMessage('')
  try{
   const r=await fetch('/api/vimelo-workspace/invitations',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({email,displayName:name})})
   const data=await r.json()
   if(!r.ok||typeof data.inviteUrl!=='string')throw new Error('denied')
   const u=new URL(data.inviteUrl)
   if(u.origin!==location.origin||u.pathname!=='/vimelo-workspace'||u.search||!/^#invite=[A-Za-z0-9_-]{43}$/.test(u.hash))throw new Error('invalid')
   setLink(u.href);setExpires(data.expiresAt);setEmail('');setName('');setConfirm(false);router.refresh()
  }catch{setMessage('Inbjudan kunde inte bekräftas. Kontrollera aktuell åtkomst.')}finally{setBusy(false)}
 }
 async function revoke(){
  if(!member||busy||!window.confirm('Återkalla VIMELO-åtkomsten och avsluta alla personens sessioner?'))return
  setBusy(true);setLink('');setMessage('')
  try{
   const r=await fetch('/api/vimelo-workspace/revoke',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({memberId:member.id})})
   if(!r.ok)throw new Error('denied')
   setMessage('Åtkomsten är återkallad.');router.refresh()
  }catch{setMessage('Återkallningen kunde inte bekräftas.')}finally{setBusy(false)}
 }
 return <section className="mx-auto my-6 max-w-3xl rounded-2xl border border-slate-600 bg-slate-900 p-6 text-slate-100">
  <h2 className="text-xl font-semibold">VIMELO-samarbete</h2>
  <p className="mt-2 text-sm">Endast VIMELOs veckolista. Ingen åtkomst till andra företag, Omnira-inställningar eller utskick.</p>
  <p className="mt-3">{member?'Aktiv plats: '+member.displayName:'Ingen aktiv samarbetspartner.'}</p>
  {member&&<button type="button" disabled={busy} onClick={revoke} className="mt-3 rounded-lg border border-red-400 px-4 py-2 text-red-200">Återkalla</button>}
  {canInvite&&<form className="mt-5 grid gap-3" onSubmit={e=>{e.preventDefault();void issue()}}>
   <label>Namn<input className="block w-full rounded-md bg-slate-800 p-2" maxLength={40} required value={name} onChange={e=>setName(e.target.value)}/></label>
   <label>Verifierad e-postadress<input className="block w-full rounded-md bg-slate-800 p-2" type="email" autoComplete="off" maxLength={254} required value={email} onChange={e=>setEmail(e.target.value)}/></label>
   <label className="text-sm"><input type="checkbox" required checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> Jag har kontrollerat mottagaren och godkänner åtkomst endast till VIMELO. Ny länk för samma person avslutar tidigare sessioner.</label>
   <button type="submit" disabled={busy||!confirm} className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">Skapa privat engångslänk</button>
  </form>}
  {!canInvite&&<p className="mt-3 text-sm">Nya inbjudningar är inte öppna.</p>}{link&&<div className="mt-4"><p>Länken är giltig till {new Date(expires).toLocaleString('sv-SE')}. Den har inte skickats. Dela endast direkt med verifierad mottagare, utan spårning.</p><input readOnly aria-label="Privat engångslänk" type="password" value={link} className="mt-2 block w-full rounded-md bg-slate-800 p-2"/><button className="mt-2 rounded-lg border px-3 py-2" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(link);setMessage('Privat länk kopierad. Dela bara med rätt mottagare.')}catch{setMessage('Kopieringen misslyckades.')}}}>Kopiera privat länk</button></div>}
  {message&&<p role="status" className="mt-3 text-sm text-amber-200">{message}</p>}
 </section>
}
