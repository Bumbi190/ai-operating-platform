import React from 'react'
import Link from 'next/link'
import {notFound} from 'next/navigation'
import {createClient} from '@/lib/supabase/server'
import {isPlatformOperatorEmail} from '@/lib/auth/platform-operator'
import {readResearchSnapshot} from '@/lib/crypto-lab/research-owner-snapshot'
import {researchIsStale} from '@/lib/crypto-lab/research-contract.mjs'
import {OSPage} from '@/components/platform/os/OSPage'
import {ResearchAutoRefresh} from '@/components/platform/crypto-lab/ResearchAutoRefresh'
export const dynamic='force-dynamic'
const usd=(x:number)=>new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(x)
const time=(x:string)=>new Date(x).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'})
const pct=(x:number)=>new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2,minimumFractionDigits:2}).format(x)+' %'
async function getQuote(){
 try{
  const res=await fetch('https://api.kraken.com/0/public/Trades?pair=XBTUSD&count=1',{redirect:'error',signal:AbortSignal.timeout(4500),cache:'no-store'})
  if(!res.ok)return null
  const body=await res.json()
  if(!Array.isArray(body.error)||body.error.length)return null
  const row=body.result?.XXBTZUSD?.at(-1)
  const price=Number(row?.[0]),at=Number(row?.[2])*1000,age=Date.now()-at
  return Number.isFinite(price)&&price>0&&age>=0&&age<90000?{price,at}:null
 }catch{return null}
}
export default async function ResearchPage(){
 const db=await createClient()
 const {data:{user},error}=await db.auth.getUser()
 if(error||!user||!isPlatformOperatorEmail(user.email))notFound()
 const state=await readResearchSnapshot(db,user.id)
 const stale=state&&researchIsStale(state)
 const panel='rounded-2xl border border-white/10 bg-slate-900/70 p-4 sm:p-5'
 const active=state?.strategies.filter(s=>s.openPosition)??[]
 const quote=active.length&&!stale?await getQuote():null
 const trades=state?.strategies.flatMap(s=>s.closedTrades.map(t=>({...t,name:s.name,id:s.id}))).sort((a,b)=>Date.parse(b.exit.at)-Date.parse(a.exit.at))??[]
 return <OSPage density="comfortable">
  <ResearchAutoRefresh />
  <Link href="/crypto-lab" className="text-sm text-cyan-300 hover:underline">Tillbaka till Crypto Lab</Link>
  <div className="mt-4 flex flex-wrap items-center gap-3"><h1 className="text-3xl font-semibold text-white">Forskningsportföljer</h1><span className="rounded-full border border-cyan-400/40 px-3 py-1 text-xs text-cyan-300">PAPER ONLY</span></div>
  <p className="text-sm text-slate-400 mt-2">Sex separata demokonton. Interimistisk OOS-utvärdering, inte verifierad lönsamhet. Ingen riktig handel.</p>
  {!state?<div className={panel+' mt-6'}><h2 className="font-semibold text-amber-200">Ingen verifierad synk ännu</h2><p className="mt-2 text-sm text-slate-300">Väntar på en bekräftad privat forskningsrapport från Hultgren. Inga påhittade resultat visas.</p></div>:<>
   <p role="status" className={'mt-4 text-sm '+(stale?'text-amber-300':'text-slate-400')}>{stale?'Inaktuell snapshot':'Senast verifierade snapshot'}: {time(state.asOf)} · läses om varje minut när fliken är synlig</p>
   <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Öppna positioner',state.openCount],['Avslutade OOS',state.closedOOS],['Formellt framåttest',state.formalForwardClosed],['Verifierat lönsamma',0]].map(([label,n])=><div key={label} className={panel}><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-2xl font-semibold text-white tabular-nums">{n}</p></div>)}</div>
   <h2 className="mt-7 mb-3 text-xl font-semibold text-white">{stale?'Positioner vid senast verifierad tid':'Aktiva positioner'}</h2>
   {state.source.iteration.startsWith('ledger-')&&<p className="mb-3 text-xs text-amber-200">Journaler med luckor. Timstrategier och 15-minutersstrategier uppdateras separat. Tiden ovan g?ller senaste observationen.</p>}
   {quote&&<p className="mb-3 text-sm text-slate-300">Kraken BTC/USD ? {time(new Date(quote.at).toISOString())} ? Orealiserat resultat efter k?pavgift, f?re s?ljavgift och prisglidning.</p>}
   <div className="grid gap-3 md:grid-cols-2">{active.map(s=>{const p=s.openPosition!;return <section key={s.id} className={panel}><div className="flex items-center justify-between"><h3 className="font-semibold text-white">{s.name}</h3><span className="text-xs text-emerald-300">LONG</span></div><dl className="mt-3 grid grid-cols-2 gap-4 text-sm">{[['Ingångspris',usd(p.priceUsd)],['Kvantitet',String(p.quantity)],['Öppnades',time(p.at)],['Ingångsavgift',usd(p.feeUsd)],['BTC/USD',quote?usd(quote.price):'Ej verifierat'],['Orealiserat P&L',quote&&quote.at>=Date.parse(p.at)?usd((quote.price-p.priceUsd)*p.quantity-p.feeUsd):'Ej verifierat'],['Stop-loss','Ej verifierat']].map(([label,v])=><div key={label}><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 text-white tabular-nums break-words">{v}</dd></div>)}</dl></section>})}{active.length===0&&<p className="text-sm text-slate-400">Inga öppna positioner i denna rapport.</p>}</div>
   <h2 className="mt-7 mb-3 text-xl font-semibold text-white">Strategier</h2>
   <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{state.strategies.map(s=><section className={panel} key={s.id}><div className="flex items-center gap-2 justify-between"><h3 className="font-medium text-white">{s.name}</h3><span className="text-xs text-slate-400">{s.frequency}</span></div><div className="mt-2 text-xl font-semibold text-white tabular-nums">{usd(s.equityUsd)}</div><p className={'text-sm tabular-nums '+(s.returnPct<0?'text-rose-300':'text-emerald-300')}>{pct(s.returnPct)}</p><p className="mt-2 text-xs text-slate-400">{s.closedOOS} avslutade OOS · {s.openPosition?'öppen position':'ingen position'}</p></section>)}</div>
   <h2 className="mt-7 mb-3 text-xl font-semibold text-white">Avslutade OOS-affärer</h2>
   <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4 sm:p-5 overflow-x-auto overflow-y-hidden scrollbar-thin"><table className="w-full text-left text-sm min-w-[560px]"><thead className="text-xs text-slate-400"><tr>{['Strategi','Avslut','Ingång','Utgång','Netto'].map(s=><th key={s} scope="col" className="p-2">{s}</th>)}</tr></thead><tbody className="tabular-nums text-slate-200">{trades.map(t=><tr key={t.id+t.exit.at} className="border-t border-white/10"><td className="p-2">{t.name}</td><td className="p-2">{time(t.exit.at)}</td><td className="p-2">{usd(t.entry.priceUsd)}</td><td className="p-2">{usd(t.exit.priceUsd)}</td><td className={'p-2 '+(t.pnlUsd<0?'text-rose-300':'text-emerald-300')}>{usd(t.pnlUsd)}</td></tr>)}</tbody></table>{trades.length===0&&<p className="text-sm text-slate-400">Inga avslutade affärer i denna rapport.</p>}</div>
   <p className="mt-5 text-xs text-slate-400">FORGE är separat forskning, inte en aktiv handelsportfölj. Källa: {state.source.iteration}.</p>
  </>}
 </OSPage>
}
