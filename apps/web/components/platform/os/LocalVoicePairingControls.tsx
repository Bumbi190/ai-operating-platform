'use client'

import type { AtlasVoiceSession } from '@/lib/atlas/voice-pilot/use-voice-session'

/** One click; first connection requires approval in the local Windows dialog. */
export function LocalVoicePairingControls({session:s}: {session: Pick<AtlasVoiceSession,'pairingRequired'|'paired'|'pairing'|'opening'|'startMic'|'disconnectLocalVoice'> & Partial<Pick<AtlasVoiceSession,'pinnedVoice'>>}) {
  if(!s.pairingRequired)return null
  return <section aria-label="Lokal röstanslutning" style={{padding:12,border:'1px solid rgba(148,163,184,.3)',borderRadius:12,margin:'10px 0'}}>
    <strong>Hultgren · lokal taligenkänning</strong>
    <p role="status">{s.paired?(s.pinnedVoice?'Ansluten · lokal taligenkänning':'Ansluten · lokal taligenkänning och talsyntes'):s.pairing?'Ansluter · godkänn dialogen om den visas':'Redo att ansluta · ingen betald reservröst'}</p>
    {s.paired?<button type="button" onClick={s.disconnectLocalVoice}>Koppla från Hultgren</button>:
      <>
        <button type="button" disabled={s.pairing||s.opening} onClick={()=>void s.startMic()} style={{display:'block',width:'100%',padding:'10px 12px',borderRadius:8,background:'#13505b',color:'#fff',fontWeight:600,marginTop:8}}>
          {s.pairing||s.opening?'Ansluter…':'Prata med Atlas'}
        </button>
        <p style={{fontSize:12,marginTop:8}}>Starta Atlas Voice på Hultgren om datorn inte hittas. Första anslutningen kräver ett lokalt godkännande.</p>
      </>}
  </section>
}
