// QA only: actual Atlas UI/worklet/Silero + real local worker.
// Authentication and model response deliberately simulated; no real user data.
import React from 'react'
import {createRoot} from 'react-dom/client'
import {AtlasVoiceTrial} from '../app/(platform)/atlas/rosttest/voice-trial'
import {simulateSignout} from './atlas-voice-pilot-boundaries'
const nativeFetch=window.fetch.bind(window)
const NativeContext=window.AudioContext
const allowed=document.documentElement.dataset.localCompanion!
const stats={tracks:0,opened:0,chat:0,stt:0,tts:0,localSpeechBytes:0,paid:0,legacy:0,forbidden:0,question:'',lastText:''}
Object.assign(window,{voiceQa:stats})
class NoCloudRecognition {start(){stats.legacy++;throw Error('legacy recognition forbidden')}}
Object.assign(window,{SpeechRecognition:NoCloudRecognition,webkitSpeechRecognition:NoCloudRecognition})
let context:AudioContext|null=null, destination:MediaStreamAudioDestinationNode|null=null, buffer:AudioBuffer|null=null
Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
  stats.opened++
  context??=new NativeContext()
  await context.resume()
  destination=context.createMediaStreamDestination()
  buffer??=await context.decodeAudioData(await (await nativeFetch('/fixture.wav')).arrayBuffer())
  for(const track of destination.stream.getAudioTracks()){
    stats.tracks++
    const stop=track.stop.bind(track);let done=false
    track.stop=()=>{if(!done){done=true;stats.tracks--}stop()}
  }
  return destination.stream
}})
async function say(){
  if(!context||!destination||!buffer||!stats.tracks)throw Error('fixture mic not open')
  const s=context.createBufferSource();s.buffer=buffer;s.connect(destination);s.start()
  s.onended=()=>s.disconnect()
}
const encoder=new TextEncoder()
window.fetch=async (input,init)=>{
  const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url
  const url=new URL(raw,location.origin)
  const method=init?.method??'GET'
  if(url.origin===allowed){
    const r=await nativeFetch(input,init)
    if(url.pathname==='/stt'&&r.ok){stats.stt++;const result=await r.clone().json();stats.lastText=result.text;if(result.paid!==false)stats.paid++}
    if(url.pathname==='/tts'&&r.ok){stats.tts++;stats.localSpeechBytes=(await r.clone().arrayBuffer()).byteLength;if(r.headers.get('x-atlas-voice-paid')!=='false')stats.paid++}
    return r
  }
  if(url.origin===location.origin&&url.pathname==='/api/atlas/voice-pilot/speech'&&method==='GET')
    return Response.json({localOnly:true,localReady:false,pairingRequired:true,premiumCapSek:null,voices:[{key:'cillian',label:'Cillian · lokal'},{key:'silent',label:'Tyst läge'}]})
  if(url.origin===location.origin&&url.pathname==='/api/conversations'&&method==='POST')
    return Response.json({id:'50000000-0000-4000-8000-000000000001'})
  if(url.origin===location.origin&&url.pathname==='/api/chat'&&method==='POST'){
    stats.chat++
    const body=JSON.parse(String(init?.body))
    stats.question=JSON.stringify(body)
    return new Response(new ReadableStream({start(c){for(const e of [{event:'text',text:'Jag arbetar lokalt.'},{event:'done'}])c.enqueue(encoder.encode('data: '+JSON.stringify(e)+'\n\n'));c.close()}}))
  }
  if(url.origin===location.origin&&(url.pathname.startsWith('/atlas-vad/')||url.pathname==='/fixture.wav'||url.pathname==='/atlas-voice-recorder.js'))return nativeFetch(input,init)
  if(url.pathname==='/api/chat/tts'||url.pathname==='/api/atlas/voice-pilot/speech'||url.pathname==='/api/atlas/voice-pilot/stream'){stats.legacy++;throw Error('paid or legacy voice denied')}
  stats.forbidden++;throw Error('unexpected fixture request')
}
createRoot(document.getElementById('root')!).render(<><p>Isolerat röstprov. Simulerad inloggning och intelligens.</p><button id="say" onClick={()=>void say()}>Spela syntetisk testfråga</button><button id="signout" onClick={simulateSignout}>Simulera utloggning</button><AtlasVoiceTrial streamingAvailable /></>)
