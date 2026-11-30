'use client'

import { useRef } from 'react'
import type { AtlasVoiceSession } from '@/lib/atlas/voice-pilot/use-voice-session'

/** One-time foreground pairing; no credential storage, auto-submit, or cloud fallback. */
export function LocalVoicePairingControls({session:s}: {session: Pick<AtlasVoiceSession,'pairingRequired'|'paired'|'pairing'|'connectLocalVoice'|'disconnectLocalVoice'>}) {
  const port=useRef<HTMLInputElement>(null), code=useRef<HTMLInputElement>(null)
  if(!s.pairingRequired)return null
  return <section aria-label="Lokal röstanslutning" style={{padding:12,border:'1px solid rgba(148,163,184,.3)',borderRadius:12,margin:'10px 0'}}>
    <strong>Hultgren · lokal Atlas-röst</strong>
    <p role="status">{s.paired?'Parkopplad · lokal taligenkänning och talsyntes':'Inte parkopplad · ingen automatisk molnreserv'}</p>
    {s.paired?<button type="button" onClick={s.disconnectLocalVoice}>Koppla från Hultgren</button>:
      <form autoComplete="off" onSubmit={e=>{
        e.preventDefault()
        if(s.pairing||!port.current||!code.current)return
        const n=Number(port.current.value), secret=code.current.value.trim()
        code.current.value=''
        void s.connectLocalVoice(n,secret)
      }}>
        <p>Starta Atlas Voice lokalt på datorn. Ange porten och engångskoden från startfönstret. Tillåt webbläsarens lokala anslutning om den frågar.</p>
        <label style={{display:'block',marginTop:8}}>Port
          <input ref={port} required inputMode="numeric" pattern="[1-9][0-9]{3,4}" maxLength={5} autoComplete="off" style={{display:'block',width:'100%'}}/>
        </label>
        <label style={{display:'block',marginTop:8}}>Engångskod
          <input ref={code} required type="password" autoComplete="off" spellCheck={false} minLength={43} maxLength={43} style={{display:'block',width:'100%'}}/>
        </label>
        <button type="submit" disabled={s.pairing} style={{marginTop:10}}>{s.pairing?'Ansluter…':'Parkoppla Hultgren'}</button>
      </form>}
  </section>
}
