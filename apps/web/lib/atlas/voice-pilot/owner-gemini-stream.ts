import { createSystemTools, systemSetup, type OwnerSystem } from './live-system-tools'
import { liveProjectTools, projectLiveSetup, type ProjectReader } from './project-live-tools'
import type { RawData, WebSocket as BrowserSocket } from 'ws'
import WebSocket from 'ws'
import { atlasGreetingRequest, mayFlushVoiceTurn, ownerCallControl } from './owner-call'
import { OMNIRA_LIVE_CONTEXT } from '@/lib/atlas/demo/project-tour.mjs'

const voiceTrialInstruction = [
 'Du är Atlas, Andrés röstassistent i Omnira. Tala naturlig svenska med varm, lugn ton.',
 'Lyssna klart och svara kort, oftast i en eller två meningar. Ställ en fråga i taget.',
 'Det här är ett röstprov. Du har ingen åtkomst till projekt, skärm, mejl eller dator och kan inte utföra åtgärder.'
].join(' ')

const swedishVoiceInstruction = 'Svara alltid på svenska med naturligt svenskt uttal. Byt inte språk när du hör bakgrundsljud, främmande ord eller läser en engelsk källa; förklara på svenska.'
function withSwedishVoice<T extends {systemInstruction:{parts:{text:string}[]}}>(setup:T):T{
 const parts=setup.systemInstruction.parts
 if(parts.some(part=>part.text.includes(swedishVoiceInstruction)))return setup
 return {...setup,systemInstruction:{...setup.systemInstruction,parts:[{text:swedishVoiceInstruction+' '+parts[0].text},...parts.slice(1)]}}
}

/** One authenticated voice-only provider stream. No browser page or arbitrary text inputs. */
export function serveOwnerGeminiVoice(browser:BrowserSocket,key:string,deadline:number|null,signal:AbortSignal,{model='gemini-3.1-flash-live-preview',phone=false,read,singleTrial=false,system}:{system?:OwnerSystem;singleTrial?:boolean;read?:ProjectReader;model?:'gemini-3.1-flash-live-preview'|'gemini-3.8-live',phone?:boolean}={}){
 return new Promise<void>(resolve=>{
  const started=Date.now()
  const ms=deadline===null?null:Math.min(45000,deadline-started)
  // 16 kHz mono PCM16, with two seconds of scheduling jitter. No fixed trial byte budget.
  const inputLimit=()=>singleTrial?(Date.now()-started+2000)*32:1440000
  // Aggregate tool outcomes only. Never log voice content, arguments, or return values.
  const reads={portfolio:0,project:0,memory:0,web:0,quote:0,carMarket:0,unavailable:0}
  let answering=false,overlapBytes=0
  const usage={reports:0,prompt:0,response:0,thoughts:0,inAudio:0,inText:0,inVideo:0,outAudio:0,outText:0}
  const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:0
  const invalid=singleTrial ? (!phone||!!read||deadline!==null) : (ms===null||!Number.isFinite(ms)||ms<=0)
  if((system&&!singleTrial)||invalid||signal.aborted||browser.readyState!==1){browser.close(1008);resolve();return}
  const link='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
  const upstream=new WebSocket(link,{headers:{'x-goog-api-key':key},maxPayload:524288,handshakeTimeout:8000,followRedirects:false})
  const projectTools=phone && read ? liveProjectTools(read,signal) : null
  let ready=false,done=false,inBytes=0,outBytes=0,turns=0,interruptions=0,turnInput=0,flushes=0,greeting=false
  let greetingDeadline:ReturnType<typeof setTimeout>|undefined
  const timer=ms===null?undefined:setTimeout(()=>end(1000),ms)
  const abort=()=>end(1008)
  const event=(type:string)=>{
   if(browser.readyState===1)try{browser.send(JSON.stringify({type}),{binary:false})}catch{end(1011)}
  }
  let lastVideoAt=0
  const systemTools=system?createSystemTools(system,signal,message=>{
   if(done||browser.readyState!==1||signal.aborted)throw new Error('call_ended')
   browser.send(JSON.stringify(message),{binary:false})
  },jpeg=>{
   if(done||!ready||greeting||signal.aborted||upstream.readyState!==1||upstream.bufferedAmount>32768)return
   lastVideoAt=Date.now()
   upstream.send(JSON.stringify({realtimeInput:{video:{mimeType:'image/jpeg',data:jpeg}}}))
  }):null
  const tools=systemTools??projectTools
  function end(code:number){
   if(done)return
   done=true;tools?.cancel();clearTimeout(timer);clearTimeout(greetingDeadline);signal.removeEventListener('abort',abort)
   console.info('[atlas-gemini-owner-stream]',{code,ready,inputBytes:inBytes,outputBytes:outBytes,turns,interruptions,flushes,...(singleTrial?{elapsedMs:Date.now()-started,system:!!system,screen:!!lastVideoAt,usage,reads,overlapBytes}:{})})
   browser.off('message',onMic)
   try{if(upstream.readyState===0||upstream.readyState===1)upstream.terminate()}catch{}
   try{if(browser.readyState===1)browser.close(code)}catch{}
   resolve()
  }
  function finishGreeting(){
   if(!greeting)return
   greeting=false;clearTimeout(greetingDeadline);event('greeting-complete')
  }
  function onMic(raw:RawData,binary:boolean){
   if(!ready||done||(deadline!==null&&Date.now()>=deadline)){end(1008);return}
   const data=Array.isArray(raw)?Buffer.concat(raw):Buffer.from(raw as ArrayBuffer)
   if(!binary){
    if(!phone||!ownerCallControl(data)){
     if(systemTools?.control(data))return
     end(1008);return
    }
    if(greeting||!mayFlushVoiceTurn(turnInput,flushes,singleTrial))return
    if(upstream.bufferedAmount>131072){end(1008);return}
    flushes++;turnInput=0
    try{upstream.send(JSON.stringify({realtimeInput:{audioStreamEnd:true}}))}catch{end(1011)}
    return
   }
   if(greeting&&!singleTrial)return
   if(data.length<2||data.length%2!==0||data.length>6400||inBytes+data.length>inputLimit()||upstream.bufferedAmount>(systemTools?327680:131072)){end(1008);return}
   if(answering)overlapBytes+=data.length
   inBytes+=data.length;turnInput+=data.length
   try{upstream.send(JSON.stringify({realtimeInput:{audio:{data:data.toString('base64'),mimeType:'audio/pcm;rate=16000'}}}))}catch{end(1011)}
  }
  browser.once('close',()=>end(1000))
  browser.on('error',()=>end(1011))
  browser.on('message',onMic)
  signal.addEventListener('abort',abort,{once:true})
  upstream.on('error',()=>end(1011));upstream.once('close',code=>end(code===1000?1000:1011))
  upstream.on('open',()=>{
   if(done)return
   try{upstream.send(JSON.stringify({setup:{model:'models/'+model,generationConfig:{responseModalities:['AUDIO'],maxOutputTokens:system?3072:256,speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Charon'}},...(model==='gemini-3.8-live'?{languageCode:'sv'}:{})}},...(singleTrial?{realtimeInputConfig:{automaticActivityDetection:{disabled:false,startOfSpeechSensitivity:'START_SENSITIVITY_HIGH',silenceDurationMs:650},activityHandling:'START_OF_ACTIVITY_INTERRUPTS'}}:{}),...withSwedishVoice(system ? systemSetup(system.memory,system) : projectTools ? projectLiveSetup : {systemInstruction:{parts:[{text:singleTrial?voiceTrialInstruction:OMNIRA_LIVE_CONTEXT}]}})}}))}catch{end(1011)}
  })
  upstream.on('message',raw=>{
    if(done)return
    try{
     const m=JSON.parse(raw.toString())
     if(m.error){end(1011);return}
     if(m.goAway){
      if(singleTrial)event('provider-expiring')
      else {end(1011);return}
     }
     if(singleTrial&&m.usageMetadata){
      const u=m.usageMetadata
      usage.reports++
      usage.prompt+=count(u.promptTokenCount)
      usage.response+=count(u.responseTokenCount)
      usage.thoughts+=count(u.thoughtsTokenCount)
      const by=(a:unknown,m:string)=>Array.isArray(a)?count(a.find(x=>x?.modality===m)?.tokenCount):0
      usage.inAudio+=by(u.promptTokensDetails,'AUDIO')
      usage.inText+=by(u.promptTokensDetails,'TEXT')
      usage.inVideo+=by(u.promptTokensDetails,'VIDEO')+by(u.promptTokensDetails,'IMAGE')
      usage.outAudio+=by(u.responseTokensDetails,'AUDIO')
      usage.outText+=by(u.responseTokensDetails,'TEXT')
     }
     if(m.toolCallCancellation){
       tools?.cancel(m.toolCallCancellation.ids)
       event('lookup-finished')
     }
     if(m.toolCall){
       if(!tools||!ready||greeting||!inBytes){end(1008);return}
       event('lookup')
       void tools.respond(m.toolCall.functionCalls).then(reply=>{
         if(done||signal.aborted||upstream.readyState!==1)return
         event('lookup-finished')
         if(reply){
           for(const r of reply.toolResponse.functionResponses){
             if(!r)continue
             if(r.name==='list_projects')reads.portfolio++
             else if(r.name==='project_status')reads.project++
             else if(r.name==='search_memory')reads.memory++
             else if(r.name==='search_web')reads.web++
             else if(r.name==='crypto_quote')reads.quote++
             else if(r.name==='handlarborsen_market')reads.carMarket++
             else continue
             if('error' in r.response)reads.unavailable++
           }
           upstream.send(JSON.stringify(reply))
         }
       }).catch(()=>end(1011))
       return
     }
     if(m.setupComplete&&!ready){
      ready=true
      if(phone){
       greeting=true
       event('ready-call')
       greetingDeadline=setTimeout(finishGreeting,5000)
       upstream.send(JSON.stringify(atlasGreetingRequest()))
      }else event('ready')
     }
     if(!ready)return
     if(m.serverContent?.interrupted){
      tools?.cancel()
      interruptions++;answering=false;systemTools?.turnComplete()
      event('interrupt');finishGreeting()
      if(!m.serverContent.turnComplete)return
     }
     for(const part of m.serverContent?.interrupted?[]:(m.serverContent?.modelTurn?.parts??[])){
      const a=part.inlineData
      if(typeof a?.mimeType!=='string'||!/^audio\/pcm(?:;\s*rate=24000)?$/i.test(a.mimeType)||typeof a.data!=='string')continue
      const bytes=Buffer.from(a.data,'base64')
      if(!bytes.length||bytes.length%2!==0||(!singleTrial&&outBytes+bytes.length>1440000)||browser.bufferedAmount>196608){end(1011);return}
      answering=true;outBytes+=bytes.length
      if(browser.readyState===1)browser.send(bytes,{binary:true})
     }
     if(m.serverContent?.turnComplete){
      turns++;turnInput=0;answering=false;systemTools?.turnComplete()
      if(greeting)finishGreeting()
      else if(phone)event('turn-complete')
     }
    }catch{end(1011)}
  })
  if(signal.aborted)abort()
 })
}
