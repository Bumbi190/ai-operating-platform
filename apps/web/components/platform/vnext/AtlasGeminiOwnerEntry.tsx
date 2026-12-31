'use client'

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import {sendQuestion,type LiveUplink} from '@/lib/atlas/voice-pilot/live-turn'
import type { projectMicrophone } from '@/lib/atlas/voice-pilot/project-local'
import { offerStratoDraft, stratoLabels, type DraftState } from '@/lib/atlas/voice-pilot/live-strato-draft'
import { useLiveNavigation } from './AtlasLiveContext'
import { AtlasSearchResult, type LiveSearchResult } from './AtlasSearchResult'
import { LiveDraft, LiveScreen } from './AtlasLiveAids'
import { AudioLines } from 'lucide-react'
import styles from './AtlasHomeVNext.module.css'
import { OWNER_END_AUDIO, startOwnerRingback } from '@/lib/atlas/voice-pilot/owner-call'
import { createPcmResampler, ownerVoiceClosePlan, pcm16, waitForOwnerAudioPlayback } from '@/lib/atlas/voice-pilot/pcm'

import { NearEndGate, PlaybackReference } from '@/lib/atlas/voice-pilot/near-end'

type Microphone=ReturnType<typeof projectMicrophone>
type IntegratedCall={
  onAssistant?:(enabled:boolean)=>void
  onExhausted:()=>void
  startWithoutGemini?:()=>void
  startLocal?:()=>Promise<Microphone|undefined>
  uplink:{current:LiveUplink|null}
  cancel:{current:(()=>void)|null}
  disabled:boolean
  hangup:()=>void
  localRunning:boolean
  onReady:(ready:boolean)=>void
}
export type DialMode='system'|'audio'
export type DirectDial={
  start:(event:{isTrusted:boolean},mode?:DialMode)=>void
  close:()=>void
}

export function AtlasGeminiOwnerEntry({onActive,call:legacy,direct}:{onActive?:(active:boolean)=>void;call?:IntegratedCall;direct?:Ref<DirectDial>}) {
  // The direct owner call never loads or attaches a paired desktop microphone.
  const call=direct?undefined:legacy
  const [results,setResults]=useState<LiveSearchResult[]>([])
  const cutOff=useRef<null|(()=>void)>(null)
  const [detail,setDetail]=useState('')
  const [durationSeconds,setDurationSeconds]=useState(45)
  const [singleTrial,setSingleTrial]=useState(false)
  const [assistant,setAssistant]=useState(!!direct)
  const [system,setSystem]=useState(true)
  const [memory,setMemory]=useState(!!direct)
  const [drafts,setDrafts]=useState<Array<{subject:string;body:string;id:string}>>([])
  const [delivery,setDelivery]=useState<{id:string;state:DraftState}|null>(null)
  const pendingOffer=useRef<AbortController|null>(null)
  const navigation=useLiveNavigation()
  const frame=useRef<null|((jpeg:string|null)=>void)>(null)
  const sendFrame=useCallback((jpeg:string|null)=>frame.current?.(jpeg),[])
  const continuous=assistant||singleTrial
  const [seconds,setSeconds]=useState(0)
  const [expiring,setExpiring]=useState(false)
  const [freeOnly,setFreeOnly]=useState(false)
  const [share,setShare]=useState(false)
  const [lookup,setLookup]=useState(false)
  const [paidDemo,setPaidDemo]=useState(false)
  const [status,setStatus]=useState<'idle'|'checking'|'preview'|'denied'|'ready'|'starting'|'speaking'|'draining'|'ended'|'no-answer'|'audio-unavailable'|'used'>('idle')
  const [phase,setPhase]=useState<'dialing'|'greeting'|'listening'|'waiting'|'answering'|'retry'>('dialing')
  const endUtterance=useRef<null|(()=>void)>(null)
  const launchButton=useRef<HTMLButtonElement>(null)
  const integrated=!!call
  useEffect(()=>{if(status==='ready'&&!integrated)launchButton.current?.focus()},[status,integrated])
  useEffect(()=>{if(integrated)void check()},[integrated])
  const stop=useRef<null|(()=>void)>(null)
  useEffect(()=>{
    const hangup=()=>stop.current?.()
    window.addEventListener('pagehide',hangup)
    return ()=>{window.removeEventListener('pagehide',hangup);hangup()}
  },[])
  async function check(){
    setShare(false);setStatus('checking')
    try{
      const r=await fetch('/api/atlas/gemini-owner',{credentials:'same-origin',cache:'no-store',redirect:'error'})
      const x=r.ok?await r.json():null
      const trial=x?.singleTrial===true&&x?.paidDemo===true
      const enabled=x?.assistant===true&&x?.paidDemo===true
      setAssistant(enabled)
      call?.onAssistant?.(enabled)
      setSingleTrial(trial)
      setDurationSeconds(x?.durationSeconds===15?15:45)
      setFreeOnly(x?.freeOnly===true)
      setPaidDemo(x?.paidDemo===true)
      if(x?.paidDemo && x?.availability==='exhausted')call?.onExhausted()
      setStatus(x?.mode==='owner-preview'?(x.grantConfigured===true?'ready':'preview'):'denied')
    }catch{setStatus('denied')}
  }
  function start(event:{isTrusted:boolean},mode:DialMode='system'){
    if(!direct||!event.isTrusted||stop.current)return
    void begin(mode)
  }
  useImperativeHandle(direct,()=>({
    start,
    close:()=>{stop.current?.();setStatus('idle');setResults([]);setDrafts([]);setDelivery(null);setDetail('')}
  }))
  async function begin(mode?:DialMode){
    if(stop.current||call?.disabled||(singleTrial&&call?.startLocal))return
    setResults([])
    const duplex=assistant
    const useSystem=direct?mode==='system':system
    const useMemory=useSystem&&(!!direct||memory)
    const guard=new AbortController()
    let draftStatus:DraftState|undefined
    setDetail('')
    if(direct)setSystem(useSystem)
    setPhase('dialing');setStatus('starting');onActive?.(true)
    let clock:ReturnType<typeof setInterval>|undefined
    setSeconds(0);setExpiring(false)
    let shared:Microphone|undefined
    let upload=0,questions=0,questionBytes=0
    function pause(value:boolean){shared?.pauseForLive(value);call?.onReady(!value)}
    let ws:WebSocket|null=null, mic:MediaStream|null=null, ctx:AudioContext|null=null
    let proc:ScriptProcessorNode|null=null,input:MediaStreamAudioSourceNode|null=null, limiter:GainNode|null=null
    let ended=false,sendOk=false,receivedAudio=false,draining=false,next=0,timer:ReturnType<typeof setTimeout>|undefined
    let phone=false,micSend=false,awaitsGreeting=false,turnSpoke=false,canResume=false,sentBytes=0
    let cancelRing:(()=>void)|undefined,replyDeadline:ReturnType<typeof setTimeout>|undefined
    const sources=new Set<AudioBufferSourceNode>()
    let skipReply=false,echoTailUntil=0,ringbackTailUntil=0
    const playback=new PlaybackReference(),nearEnd=new NearEndGate()
    function silence(){
      for(const src of sources){
        src.onended=null
        try{src.stop()}catch{}
        src.disconnect()
      }
      sources.clear();next=0
      if(ctx&&duplex){playback.cut(ctx.currentTime);echoTailUntil=ctx.currentTime+.30}
    }
    function stopAnswer(){
      if(ended||draining||!duplex||!phone)return
      // turnComplete can arrive before the last scheduled PCM buffer plays.
      // Only suppress later chunks if the provider is still generating this turn.
      skipReply=!canResume
      clearTimeout(replyDeadline);silence();stopRing()
      canResume=true;turnSpoke=true
      listen()
    }
    function stopRing(){if(cancelRing&&ctx&&duplex)ringbackTailUntil=ctx.currentTime+.30;cancelRing?.();cancelRing=undefined}
    function listen(retry=false){
      if(ended||draining||!canResume||sources.size)return
      pause(false);stopRing();micSend=true;sentBytes=0;setPhase(retry?'retry':'listening')
    }
    function stopOffering(){
      pendingOffer.current?.abort()
      pendingOffer.current=null
      setDelivery(d=>d?.state==='pending'?{...d,state:'expired'}:d)
    }
    function finish(state:'ended'|'denied'|'no-answer'|'audio-unavailable'|'used'){
      if(ended)return
      ended=true;cutOff.current=null;stopOffering();guard.abort();frame.current=null;upload++;clearInterval(clock)
      if(call){call.uplink.current=null;call.cancel.current=null;pause(false)}
      setLookup(false);clearTimeout(timer);clearTimeout(replyDeadline);stopRing();endUtterance.current=null;silence()
      proc?.disconnect();input?.disconnect();limiter?.disconnect();mic?.getTracks().forEach(x=>x.stop())
      if(ws&&(ws.readyState===0||ws.readyState===1))ws.close()
      if(ctx)void ctx.close().catch(()=>{})
      stop.current=null;onActive?.(false);setStatus(state)
    }
    stop.current=()=>finish('ended')
    if(call)call.cancel.current=stop.current
    try{
      ctx=new AudioContext()
      const playbackResume=ctx.resume().catch(()=>{})
      if(direct){
        // Audio is unlocked inside the trusted click, before the first network await.
        // Fail closed on a stale tab, expired login or missing billing verification.
        timer=setTimeout(()=>{if(!ended){setDetail('Åtkomstkontrollen tog för lång tid. Försök igen.');finish('denied')}},18000)
        const r=await fetch('/api/atlas/gemini-owner',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:guard.signal})
        const gate=r.ok?await r.json():null
        if(ended)return
        clearTimeout(timer)
        if(gate?.mode!=='owner-preview'||gate.assistant!==true||gate.paidDemo!==true||gate.grantConfigured!==true){
          setDetail(gate?.assistant?'Gemini kunde inte verifieras. Kontrollera anslutningen och försök igen.':'Åtkomsten till Atlas Live kunde inte bekräftas. Ladda om sidan och kontrollera inloggningen.')
          finish('denied');return
        }
      }
      if(!assistant&&call?.startLocal){
        shared=await call.startLocal()
        if(ended)return
        if(!shared){finish('denied');return}
        pause(true)
      }else{
        if(direct)setDetail('Väntar på mikrofonen…')
        try{
          const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}})
          if(ended){stream.getTracks().forEach(t=>t.stop());return}
          mic=stream
          setDetail('')
        }catch(error){
          if(ended)return
          const name=error instanceof Error?error.name:''
          setDetail(name==='NotAllowedError'?'Mikrofonen är blockerad. Tillåt mikrofonen för Omnira i webbläsaren och försök igen.':
            name==='NotFoundError'?'Ingen mikrofon hittades. Anslut en mikrofon och försök igen.':'Mikrofonen kunde inte starta. Kontrollera att den är tillgänglig.')
          finish('denied');return
        }
      }
      if(!await waitForOwnerAudioPlayback(ctx,playbackResume)){finish('audio-unavailable');return}
      if(ended)return
      const u=new URL('/api/atlas/gemini-owner/stream',location.href);u.protocol=u.protocol==='https:'?'wss:':'ws:'
      u.searchParams.set('call','1')
      if(assistant){
        u.searchParams.set('assist',useSystem?'system':'audio')
        if(useMemory)u.searchParams.set('memory','1')
      }else if(singleTrial)u.searchParams.set('trial','1')
      else if(paidDemo && share)u.searchParams.set('projects','1')
      cancelRing=startOwnerRingback(ctx)
      ws=new WebSocket(u.href);ws.binaryType='arraybuffer'
      if(assistant&&useSystem)frame.current=jpeg=>{
        if(!ended&&!draining&&sendOk&&ws?.readyState===1&&(jpeg===null||ws.bufferedAmount<32768)){
          ws.send(JSON.stringify({type:'screen',jpeg}))
        }
      }
      const active=ctx
      ws.addEventListener('message',e=>{
       if(ended)return
       try{
        if(typeof e.data==='string'){
         const message=JSON.parse(e.data)
         if(assistant&&useSystem&&typeof message.token==='string'&&sendOk&&!draining){
           const reply=(ok:boolean,v?:{view?:string;slug?:string;draftStatus?:DraftState})=>{
             if(!ended&&ws?.readyState===1)ws.send(JSON.stringify({type:'tool-result',token:message.token,ok,...v}))
           }
           if(message.type==='where'){reply(true,{...navigation.current(),draftStatus});return}
           if(message.type==='navigate'){
             void navigation.navigate(message.view,message.slug).then(ok=>reply(ok),()=>reply(false))
             return
           }
           if(message.type==='strato-draft'){
             stopOffering()
             const offer=new AbortController()
             pendingOffer.current=offer
             offer.signal.addEventListener('abort',()=>{
               if(draftStatus==='pending')draftStatus='expired'
             },{once:true})
             const draft={subject:message.subject,body:message.body,id:crypto.randomUUID()}
             setDrafts(previous=>[draft,...previous])
             function update(state:DraftState){
               if(ended||offer.signal.aborted)return
               draftStatus=state
               setDelivery({id:draft.id,state})
             }
             update('pending')
             void offerStratoDraft(draft,offer.signal,update).then(state=>{
               if(ended)return
               if(offer.signal.aborted){reply(false);return}
               update(state)
               reply(true,{draftStatus:state})
             },()=>{update('unavailable');reply(true,{draftStatus:'unavailable'})})
             return
           }
           if(message.type==='draft'){
             const draft={subject:message.subject,body:message.body,id:crypto.randomUUID()}
             setDrafts(previous=>[draft,...previous])
             reply(true)
             return
           }
         }
         if(assistant&&useSystem&&message.type==='web-result'&&sendOk&&!draining){
           const r=message.result
           if(typeof r?.answer==='string'&&typeof r.suggestions==='string'&&Array.isArray(r.links)&&typeof r.asOf==='string'){
             setResults(previous=>[r,...previous])
           }
           return
         }
         if(continuous&&message.type==='provider-expiring'){setExpiring(true);return}
         if(message.type==='lookup'){pause(true);
          clearTimeout(replyDeadline);setLookup(true);micSend=duplex;canResume=false;return
         }
         if(message.type==='lookup-finished'){setLookup(false);return}
         if(message.type==='interrupt'){
          upload++;setLookup(false);skipReply=false
          clearTimeout(replyDeadline);silence()
          if(phone){awaitsGreeting=false;turnSpoke=true;canResume=true;listen()}
          return
         }
         if(phone&&(message.type==='greeting-complete'||message.type==='turn-complete')){
          upload++;skipReply=false;const wasGreeting=awaitsGreeting
          awaitsGreeting=false;clearTimeout(replyDeadline);canResume=true
          listen(!wasGreeting&&!turnSpoke);return
         }
         if((message.type!=='ready'&&message.type!=='ready-call')||sendOk)return
         if(continuous){
          clearTimeout(timer)
          const start=performance.now()
          clock=setInterval(()=>setSeconds(Math.floor((performance.now()-start)/1000)),1000)
         }
         phone=message.type==='ready-call';awaitsGreeting=phone;canResume=!phone;micSend=duplex||!phone
         if(duplex&&phone)cutOff.current=stopAnswer
         if(!phone)stopRing()
         setPhase(phone?'greeting':'listening')
         if(phone)endUtterance.current=()=>{
          if(!ws||ended||!micSend||ws.readyState!==1||sentBytes<3200)return
          micSend=false;canResume=false;turnSpoke=false;setPhase('waiting')
          ws.send(OWNER_END_AUDIO)
          replyDeadline=setTimeout(()=>finish('no-answer'),9000)
         }
         if(shared&&call){
          if(!phone){finish('denied');return}
          call.uplink.current=pcm=>{
            if(ended||draining||!micSend||!ws||ws.readyState!==1||questions>=4||questionBytes+pcm.length>1440000)return false
            const id=++upload
            questions++;questionBytes+=pcm.length
            micSend=false;canResume=false;turnSpoke=false;pause(true);setPhase('waiting')
            sendQuestion(ws,pcm,()=>!ended&&!draining&&id===upload,
              ()=>{replyDeadline=setTimeout(()=>finish('no-answer'),9000)},()=>finish('denied'))
            return true
          }
          sendOk=true;setStatus('speaking')
          return
         }
         if(!mic){finish('denied');return}
         const resample=createPcmResampler(active.sampleRate)
         input=active.createMediaStreamSource(mic);proc=active.createScriptProcessor(duplex?1024:2048,1,1);limiter=active.createGain();limiter.gain.value=0
         proc.onaudioprocess=e=>{
          if(!ws||ended||draining||!micSend||ws.readyState!==1||ws.bufferedAmount>131072)return
          const samples=resample(e.inputBuffer.getChannelData(0))
          const now=active.currentTime
          const result=duplex?(cancelRing||now<ringbackTailUntil?nearEnd.suppress(samples):nearEnd.process(samples,now,playback,!!sources.size||now<echoTailUntil)):{frames:[samples],interrupt:false}
          // Provider interrupts active generation once it receives qualified speech.
          // Only cut locally where the provider already completed its audio.
          if(result.interrupt&&canResume&&sources.size)stopAnswer()
          for(const frame of result.frames){
            const bytes=pcm16(frame)
            if(bytes.length&&bytes.length<=6400){ws.send(bytes);sentBytes+=bytes.length}
          }
         }
         input.connect(proc);proc.connect(limiter);limiter.connect(active.destination)
         sendOk=true;setStatus('speaking')
         return
        }
        if(!(e.data instanceof ArrayBuffer)||!e.data.byteLength||e.data.byteLength%2!==0||!sendOk||skipReply||draining)return
        clearTimeout(replyDeadline);stopRing()
        if(phone){pause(true);micSend=duplex;canResume=false;turnSpoke=true;if(!awaitsGreeting)setPhase('answering')}
        const src=active.createBufferSource(), pcm=new DataView(e.data)
        const out=active.createBuffer(1,pcm.byteLength/2,24000),mono=out.getChannelData(0)
        for(let i=0;i<mono.length;i++)mono[i]=pcm.getInt16(i*2,true)/32768
        const at=next<active.currentTime+.012?active.currentTime+(duplex ? .085 : .22):next
        if(at-active.currentTime>(assistant&&useSystem?125:25)||sources.size>(assistant&&useSystem?600:100)){finish('denied');return}
        receivedAudio=true;next=at+out.duration;src.buffer=out;src.connect(active.destination);sources.add(src)
        if(duplex){playback.add(mono,at);playback.prune(active.currentTime)}
        src.onended=()=>{sources.delete(src);src.disconnect();if(duplex&&!sources.size)echoTailUntil=active.currentTime+.30;if(draining&&!sources.size)finish('ended');else if(phone)listen()};src.start(at)
       }catch{finish('denied')}
      })
      ws.addEventListener('error',()=>finish('denied'))
      ws.addEventListener('close',e=>{
        if(ended)return
        clearInterval(clock)
        if(singleTrial&&e.code===4409){finish('used');return}
        const plan=ownerVoiceClosePlan(e.code,sendOk,receivedAudio,next,active.currentTime,sources.size)
        if(!plan.drainMs){finish(plan.status);return}
        clearTimeout(timer);clearTimeout(replyDeadline)
        stopOffering();draining=true
        proc?.disconnect();input?.disconnect();limiter?.disconnect();mic?.getTracks().forEach(x=>x.stop())
        setStatus('draining')
        timer=setTimeout(()=>finish('ended'),plan.drainMs+250)
      })
      timer=setTimeout(()=>finish(sendOk?(receivedAudio?'ended':'no-answer'):'denied'),continuous?30000:paidDemo?63000:52000)
    }catch{finish('denied')}
  }
  if(direct&&status==='idle')return null
  if(call?.localRunning&&!stop.current)return <small>Gemini är frånkopplat. Atlas fortsätter med dator, mejl och projekt på Hultgren.</small>
  return (
    <section className={styles.liveTrial} aria-label="Atlas Live med Gemini">
      {call?.startWithoutGemini && (status==='preview'||status==='denied'||status==='ended'||status==='no-answer'||status==='audio-unavailable') && (
        <button type="button" className={styles.liveTrialPrimary} disabled={call.disabled} onClick={call.startWithoutGemini}>Starta Atlas Live utan Gemini</button>
      )}
      {direct && !['starting','speaking','draining'].includes(status) &&
        <button type="button" className={styles.liveTrialPrimary} onClick={e=>start(e,system?'system':'audio')}>
          <AudioLines size={17} aria-hidden="true" /> {status==='ended'?'Ring igen':'Försök igen'}
        </button>}
      {!direct && status !== 'used' && !(singleTrial&&status==='ended') && status !== 'ready' && status !== 'starting' && status !== 'speaking' && status !== 'draining' && (
        <button type="button" className={styles.liveTrialPrimary} onClick={check} disabled={status==='checking'||call?.disabled}>
          <AudioLines size={18} aria-hidden="true" />
          <span>{status === 'checking' ? 'Kontrollerar åtkomst…' : assistant&&status==='ended'?'Förbered nytt samtal':call?'Kontrollera Gemini igen':'Atlas Live'}</span>
        </button>
      )}
      {status === 'ready' && <>
        {singleTrial && <p>Gemini Live · Charon · Ett betalt röstsamtal. Avsluta själv när du är klar. Ingen projektdata eller skärmdelning.</p>}
        {assistant && <>
          <p>Gemini Live · Charon · Betalt samtal. Du avslutar själv.</p>
          <label style={{color:'#def5ff',fontSize:14}}>
            <input type="checkbox" checked={system} onChange={e=>setSystem(e.target.checked)} /> Styr Omnira och skriv utkast
          </label>
          {system && <>
            <label style={{color:'#def5ff',fontSize:14}}>
              <input type="checkbox" checked={memory} onChange={e=>setMemory(e.target.checked)} /> Sök i Atlas minne och tidigare Omnira-chattar
            </label>
            <p>Google får ljud, aktuell vy och efterfrågade projektuppgifter{memory?' samt relevanta minnes- och chattutdrag':''}. Skärmen delar du separat. Du skickar själv dina mejl.</p>
          </>}
          {!system && <p>Enbart samtalsljud till Google. Ingen åtkomst till Omnira eller skärm.</p>}
        </>}
        {singleTrial && call?.startLocal && <p>Koppla från Hultgren för det separata röstprovet.</p>}
        {paidDemo && !continuous && <label style={{color:'#def5ff',fontSize:14}}>
          <input type="checkbox" checked={share} onChange={e=>setShare(e.target.checked)} /> Låt Gemini läsa projektstatus och antal prenumerationer under samtalet
        </label>}
        <button ref={launchButton} disabled={call?.disabled||(singleTrial&&!!call?.startLocal)} type="button" className={styles.liveTrialPrimary} onClick={()=>void begin()}>
          <AudioLines size={18} aria-hidden="true" />
          <span>{assistant?(system?'Starta med Omnira':'Starta enbart röst'):singleTrial?'Starta Gemini Live':'Starta Atlas Live'}</span>
        </button>
        {!continuous && <p>{paidDemo ? 'Privat Gemini Live med Charon' : freeOnly ? 'Gratis röstprov med Charon' : 'Privat röstprov med Charon'}, högst {durationSeconds} sekunder. Ingen skärmdelning.</p>}
      </>}
      {!call && status === 'idle' && <p>Privat röstprov med Gemini.</p>}
      {status === 'preview' && <p role="status">{freeOnly ? 'Google kunde inte bekräfta gratisläget. Inget samtal startades.' : 'Privat åtkomst verifierad. Röstprovet är inte öppet just nu.'}</p>}
      {status === 'denied' && <p role="status">{detail||(assistant?'Samtalet kunde inte ansluta. Kontrollera uppkopplingen och försök igen.':'Det privata förhandsprovet är inte tillgängligt.')}</p>}
      {status === 'audio-unavailable' && <p role="status">Webbläsaren kunde inte starta ljudet. Inget samtal startades. Försök igen med fliken aktiv.</p>}
      {status === 'no-answer' && <p role="status">Inget röstsvar kom fram.</p>}
      {status === 'used' && <p role="status">Engångsprovet är redan använt. Inget nytt samtal startades.</p>}
      {status === 'ended' && <p role="status">{assistant?'Samtalet är avslutat.':'Gemini-provet är avslutat.'}</p>}
      {continuous && status==='speaking' && <p>{direct?(system?'Omnira':'Enbart röst'):'Gemini Live'} · {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</p>}
      {continuous && expiring && status==='speaking' && <p role="status">Google kommer snart att stänga anslutningen.</p>}
      {continuous && (status==='ended'||status==='used'||status==='no-answer') && <p>
        <a href="https://aistudio.google.com/spend?project=gen-lang-client-0937852879" target="_blank" rel="noopener noreferrer">Se kostnaden i Google AI Studio</a> · Uppdateringen kan dröja.
      </p>}
      {(status === 'starting' || status === 'speaking' || status === 'draining') && <>
        <p role="status">{status === 'starting' ? (detail||(!assistant&&call?.startLocal?'Förbereder Atlas på Hultgren…':'Ringer Atlas…')) : status === 'draining' ? 'Spelar upp klart…' : lookup ? 'Atlas hämtar uppgifter…' : phase === 'greeting' ? 'Atlas ansluter…' : phase === 'waiting' ? 'Väntar på Atlas…' : phase === 'answering' ? (assistant?'Atlas svarar · Du kan avbryta med rösten':'Atlas svarar…') : phase === 'retry' ? 'Inget röstsvar på förra frågan. Prova igen.' : 'Mikrofonen är redo.'}</p>
        {assistant && status==='speaking' && (phase==='answering'||phase==='greeting') &&
          <button type="button" className={styles.liveTrialSecondary} onClick={()=>cutOff.current?.()}>Avbryt svar</button>}
        {status==='speaking' && (phase==='listening'||phase==='retry') && !call?.startLocal && endUtterance.current && <button type="button" className={styles.liveTrialSecondary} onClick={()=>endUtterance.current?.()}>Jag har pratat klart</button>}
        <button type="button" className={styles.liveTrialSecondary} data-hangup={direct?'true':undefined} onClick={()=>call?call.hangup():stop.current?.()}>{direct?(status==='starting'?'Avbryt':'Lägg på'):'Avsluta Atlas Live'}</button>
      </>}
      {assistant && system && <LiveScreen active={status==='speaking'} onFrame={sendFrame} />}
      {results.map((result,index)=><AtlasSearchResult key={result.asOf+'-'+(results.length-index)} result={result} />)}
      {delivery && <p role="status">{stratoLabels[delivery.state]}</p>}
      {drafts.map(draft=>delivery?.id===draft.id&&delivery.state==='pending'?(
        <div key={draft.id}>
          <strong>{draft.subject}</strong>
          <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{draft.body}</p>
          <button type="button" className={styles.liveTrialSecondary} onClick={()=>{
            pendingOffer.current?.abort()
            setDelivery({id:draft.id,state:'expired'})
          }}>Avbryt infogning</button>
        </div>
      ):<LiveDraft key={draft.id} draft={draft} onDismiss={()=>{
          setDrafts(items=>items.filter(d=>d.id!==draft.id))
          setDelivery(d=>d?.id===draft.id?null:d)
        }} />)}
    </section>
  )
}
