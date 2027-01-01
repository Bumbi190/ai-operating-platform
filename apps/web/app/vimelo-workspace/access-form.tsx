'use client'
import {useEffect,useState} from 'react'
export function AccessForm({enabled,displayName,hasCookie}:{enabled:boolean;displayName:string|null;hasCookie:boolean}){
 const [token,setToken]=useState<string|null>(null)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 useEffect(()=>{
  // Fragments are not sent to servers. Remove the capability from the current
  // history entry immediately; retain only in memory until explicit redemption.
  const hash=location.hash
  const p=new URLSearchParams(hash.slice(1))
  const raw=p.get('invite')
  const valid=p.size===1&&raw&&/^[A-Za-z0-9_-]{43}$/.test(raw)
  if(hash||location.search)history.replaceState(null,'','/vimelo-workspace')
  if(valid)setToken(raw)
 },[])
 async function start(){
  if(!token||busy||!enabled)return
  setBusy(true);setError('')
  try{
   const r=await fetch('/api/vimelo-workspace/redeem',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:JSON.stringify({token})})
   if(!r.ok){setError(r.status===429?'För många försök. Vänta en stund.':'Länken kunde inte öppnas. Be om en ny inbjudan vid behov.');return}
   setToken(null);location.replace('/vimelo-workspace')
  }catch{setError('Anslutningen kunde inte slutföras. Försök igen.')}finally{setBusy(false)}
 }
 async function logout(){
  if(busy)return
  setBusy(true);setError('')
  try{
   const r=await fetch('/api/vimelo-workspace/logout',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',body:'{}'})
   if(!r.ok){setError('Utloggningen kunde inte verifieras. Kontakta din administratör vid behov.');return}
   location.replace('/vimelo-workspace')
  }catch{setError('Utloggningen kunde inte verifieras.')}finally{setBusy(false)}
 }
 return <main className="min-h-screen bg-[#070d13] text-white grid place-items-center px-5 py-12">
  <section className="w-full max-w-lg rounded-3xl border border-[#344553] bg-[#101c26] p-8 shadow-2xl">
   <p className="text-xs tracking-[0.3em] uppercase text-[#d3b37a]">VIMELO · Samarbete</p>
   <h1 className="mt-4 text-3xl font-semibold">{displayName?'Välkommen, '+displayName:'Din privata arbetsyta'}</h1>
   <p className="mt-4 leading-relaxed text-slate-300">{displayName?'Den här åtkomsten gäller endast VIMELO. Veckolistan öppnas när arbetsflödet är färdiggranskat.':!enabled?'Arbetsytan är ännu inte öppen.':token?'Öppna din personliga arbetsyta med engångsinbjudan.':'Öppna den personliga inbjudan du har fått från din administratör.'}</p>
   {token&&enabled&&!displayName&&<button disabled={busy} onClick={start} className="mt-7 rounded-xl bg-[#d3b37a] px-5 py-3 font-semibold text-[#101c26] disabled:opacity-50">{busy?'Öppnar…':'Öppna VIMELO'}</button>}
   {hasCookie&&<button disabled={busy} onClick={logout} className="mt-7 rounded-xl border border-slate-500 px-5 py-3 disabled:opacity-50">Logga ut</button>}
   {error&&<p role="alert" className="mt-4 text-amber-200">{error}</p>}
  </section>
 </main>
}
