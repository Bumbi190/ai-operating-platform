import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {createServer} from 'vite'
import WebSocket,{WebSocketServer} from 'ws'
const key=process.env.ATLAS_ONE_SHOT_TEST_KEY
if(!key||process.env.ATLAS_ONE_SHOT_BILLING_VERIFIED!=='1'||!process.env.ATLAS_VOICE_TEST_WAV)throw Error('explicit_pilot_grant_required')
const wave=await readFile(process.env.ATLAS_VOICE_TEST_WAV)
assert.equal(wave.toString('ascii',0,4),'RIFF')
const pcm=[];for(let i=12;i+8<=wave.length;){const n=wave.readUInt32LE(i+4);if(wave.toString('ascii',i,i+4)==='data'){pcm.push(wave.subarray(i+8,i+8+n));break}i+=8+n+(n%2)}
const data=Buffer.concat(pcm);assert.ok(data.length>10000&&data.length<200000)
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null}})
const {serveOwnerGeminiVoice}=await v.ssrLoadModule('/lib/atlas/voice-pilot/owner-gemini-stream.ts')
const server=new WebSocketServer({host:'127.0.0.1',port:0})
await new Promise(r=>server.once('listening',r))
const abort=new AbortController()
let finished
server.once('connection',w=>{finished=serveOwnerGeminiVoice(w,key,Date.now()+24000,abort.signal)})
const c=new WebSocket('ws://127.0.0.1:'+server.address().port)
let ready=false,bytes=0,chunks=0
try{
 await new Promise((ok,fail)=>{
  const t=setTimeout(()=>fail(Error('provider_no_audio')),21000)
  let started=false
  const send=async()=>{
   try{
    const audio=Buffer.concat([data,Buffer.alloc(38400)])
    for(let i=0;i<audio.length;i+=3200){if(c.readyState!==1)break;c.send(audio.subarray(i,i+3200));await delay(90)}
   }catch{clearTimeout(t);fail(Error('audio_send_failed'))}
  }
  c.on('message',(r,binary)=>{
   if(binary){bytes+=r.length;chunks++;if(bytes>16000){clearTimeout(t);ok()};return}
   if(JSON.parse(r.toString()).type==='ready'&&!started){started=true;ready=true;void send()}
  })
  c.on('error',()=>{clearTimeout(t);fail(Error('owner_stream_socket_error'))})
  c.on('close',code=>{if(bytes<=16000){clearTimeout(t);fail(Error('owner_stream_closed_'+code))}})
 })
 c.close()
 await finished
 assert.ok(ready&&bytes>16000)
 console.log(JSON.stringify({genuineGemini:true,ownerBridgeModule:true,syntheticMicrophone:true,audioBytes:bytes,chunks,closeCompleted:true}))
}catch(e){console.error(/^[a-z0-9_]+$/.test(e?.message)?e.message:'owner_bridge_test_failed');process.exitCode=2}
finally{abort.abort(); c.terminate();server.close();await v.close()}
