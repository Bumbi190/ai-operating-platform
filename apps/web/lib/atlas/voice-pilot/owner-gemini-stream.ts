import { liveProjectTools, projectLiveSetup, type ProjectReader } from './project-live-tools'
import type { RawData, WebSocket as BrowserSocket } from 'ws'
import WebSocket from 'ws'
import { atlasGreetingRequest, mayFlushVoiceTurn, ownerCallControl } from './owner-call'
import { OMNIRA_LIVE_CONTEXT } from '@/lib/atlas/demo/project-tour.mjs'

/** One authenticated voice-only provider stream. No browser page or arbitrary text inputs. */
export function serveOwnerGeminiVoice(browser:BrowserSocket,key:string,deadline:number,signal:AbortSignal,{model='gemini-3.1-flash-live-preview',phone=false,read}:{read?:ProjectReader;model?:'gemini-3.1-flash-live-preview'|'gemini-3.8-live',phone?:boolean}={}){
 return new Promise<void>(resolve=>{
  const ms=Math.min(45000,deadline-Date.now())
  if(ms<=0||signal.aborted||browser.readyState!==1){browser.close(1008);resolve();return}
  const link='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
  const upstream=new WebSocket(link,{headers:{'x-goog-api-key':key},maxPayload:524288,handshakeTimeout:8000,followRedirects:false})
  const tools=phone && read ? liveProjectTools(read,signal) : null
  let ready=false,done=false,inBytes=0,outBytes=0,turns=0,interruptions=0,turnInput=0,flushes=0,greeting=false
  let greetingDeadline:ReturnType<typeof setTimeout>|undefined
  const timer=setTimeout(()=>end(1000),ms)
  const abort=()=>end(1008)
  const event=(type:string)=>{
   if(browser.readyState===1)try{browser.send(JSON.stringify({type}),{binary:false})}catch{end(1011)}
  }
  function end(code:number){
   if(done)return
   done=true;tools?.cancel();clearTimeout(timer);clearTimeout(greetingDeadline);signal.removeEventListener('abort',abort)
   console.info('[atlas-gemini-owner-stream]',{code,ready,inputBytes:inBytes,outputBytes:outBytes,turns,interruptions,flushes})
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
   if(!ready||done){end(1008);return}
   const data=Array.isArray(raw)?Buffer.concat(raw):Buffer.from(raw as ArrayBuffer)
   if(!binary){
    if(!phone||!ownerCallControl(data)){end(1008);return}
    if(greeting||!mayFlushVoiceTurn(turnInput,flushes))return
    if(upstream.bufferedAmount>131072){end(1008);return}
    flushes++;turnInput=0
    try{upstream.send(JSON.stringify({realtimeInput:{audioStreamEnd:true}}))}catch{end(1011)}
    return
   }
   if(greeting)return
   if(data.length<2||data.length%2!==0||data.length>6400||inBytes+data.length>1440000||upstream.bufferedAmount>131072){end(1008);return}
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
   try{upstream.send(JSON.stringify({setup:{model:'models/'+model,generationConfig:{responseModalities:['AUDIO'],maxOutputTokens:256,speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Charon'}}}},...(tools ? projectLiveSetup : {systemInstruction:{parts:[{text:OMNIRA_LIVE_CONTEXT}]}})}}))}catch{end(1011)}
  })
  upstream.on('message',raw=>{
    if(done)return
    try{
     const m=JSON.parse(raw.toString())
     if(m.error||m.goAway){end(1011);return}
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
         if(reply)upstream.send(JSON.stringify(reply))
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
     if(m.serverContent?.interrupted){tools?.cancel();interruptions++;event('interrupt');finishGreeting();return}
     for(const part of m.serverContent?.modelTurn?.parts??[]){
      const a=part.inlineData
      if(typeof a?.mimeType!=='string'||!/^audio\/pcm(?:;\s*rate=24000)?$/i.test(a.mimeType)||typeof a.data!=='string')continue
      const bytes=Buffer.from(a.data,'base64')
      if(!bytes.length||bytes.length%2!==0||outBytes+bytes.length>1440000||browser.bufferedAmount>196608){end(1011);return}
      outBytes+=bytes.length
      if(browser.readyState===1)browser.send(bytes,{binary:true})
     }
     if(m.serverContent?.turnComplete){
      turns++;turnInput=0
      if(greeting)finishGreeting()
      else if(phone)event('turn-complete')
     }
    }catch{end(1011)}
  })
  if(signal.aborted)abort()
 })
}
