import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'
import { createServer } from 'vite'

// Substitute the provider transport when loading the real gateway. No network, mic or token.
test('an audio-only trial crosses 3 min and 25 turns, then hangs up on manual close',async t=>{
  const root=process.cwd()
  const vite=await createServer({
    root,configFile:false,server:{middlewareMode:true,hmr:false,watch:null},
    resolve:{alias:[{find:'@',replacement:root}]},
    plugins:[{
      name:'fake-voice-provider',enforce:'pre',
      transform(code,path){
        if(!path.endsWith('/owner-gemini-stream.ts'))return null
        assert.ok(code.includes("import WebSocket from 'ws'"))
        return code.replace("import WebSocket from 'ws'", "import {EventEmitter} from 'node:events';export class WebSocket extends EventEmitter {static last;readyState=1;bufferedAmount=0;sent=[];constructor(){super();WebSocket.last=this}send(x){this.sent.push(JSON.parse(x))}terminate(){this.readyState=3}}")
      }
    }]
  })
  try{
    const {serveOwnerGeminiVoice,WebSocket}=await vite.ssrLoadModule('/lib/atlas/voice-pilot/owner-gemini-stream.ts')
    assert.ok(WebSocket)
    t.mock.timers.enable({apis:['Date','setTimeout'],now:1_800_000_000_000})
    const start=(singleTrial,options={})=>{
      const client=Object.assign(new EventEmitter(),{readyState:1,bufferedAmount:0,audio:0,
        send(buf,{binary}){if(binary)this.audio+=buf.length},close(code){this.code=code;this.readyState=3}})
      const abort=new AbortController()
      const done=serveOwnerGeminiVoice(client,'synthetic',singleTrial?null:Date.now()+240000,abort.signal,
        {model:'gemini-3.8-live',phone:true,singleTrial,...options})
      return {client,done,provider:WebSocket.last,abort}
    }
    const {client,done,provider}=start(true)
    const receive=m=>provider.emit('message',Buffer.from(JSON.stringify(m)))
    provider.emit('open')
    assert.equal(provider.sent[0].setup.model,'models/gemini-3.8-live')
    assert.equal(provider.sent[0].setup.tools,undefined)
    assert.equal(provider.sent[0].setup.realtimeInputConfig.activityHandling,'START_OF_ACTIVITY_INTERRUPTS')
    assert.equal(provider.sent[0].setup.realtimeInputConfig.automaticActivityDetection.disabled,false)
    assert.equal(provider.sent[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Charon')
    assert.doesNotMatch(JSON.stringify(provider.sent[0].setup),/Handlarbörsen|GainPilot|The Prompt|Familje-Stunden/)
    receive({setupComplete:{}})
    receive({serverContent:{turnComplete:true}})
    const chunk=Buffer.alloc(6400)
    for(let i=0;i<230;i++){t.mock.timers.tick(200);client.emit('message',chunk,true)}
    const audio={inlineData:{mimeType:'audio/pcm;rate=24000',data:Buffer.alloc(48000).toString('base64')}}
    for(let i=0;i<32;i++)receive({serverContent:{modelTurn:{parts:[audio]}}})
    assert.equal(client.audio,32*48000)
    assert.equal(provider.sent.filter(m=>m.realtimeInput?.audio).length,230)
    t.mock.timers.tick(240000)
    for(let i=0;i<26;i++)receive({serverContent:{turnComplete:true}})
    receive({goAway:{timeLeft:'30s'}})
    assert.equal(provider.readyState,1)
    client.emit('close')
    await done
    assert.equal(provider.readyState,3)
    assert.equal(client.code,1000)
    const old=start(false)
    t.mock.timers.tick(45000)
    await old.done
    assert.equal(old.provider.readyState,3)
    const limited=start(true)
    limited.provider.emit('open')
    limited.provider.emit('message',Buffer.from(JSON.stringify({setupComplete:{}})))
    limited.provider.emit('message',Buffer.from(JSON.stringify({serverContent:{turnComplete:true}})))
    for(let i=0;i<11;i++)limited.client.emit('message',chunk,true) // more than real-time scheduling allowance
    await limited.done
    assert.equal(limited.provider.readyState,3)
    assert.equal(limited.client.code,1008)
    // Real WebSocket handler with a synthetic browser and Gemini provider.
    const live=start(true,{system:{memory:true,projects:async()=>[{slug:'demo',name:'Demo'}],
      status:async()=>null,recall:async()=>({matches:[]})}})
    const input=msg=>live.client.emit('message',Buffer.from(JSON.stringify(msg)),false)
    const providerMessage=m=>live.provider.emit('message',Buffer.from(JSON.stringify(m)))
    const events=[]
    live.client.send=(data,{binary})=>{if(!binary)events.push(JSON.parse(data))}
    live.provider.emit('open')
    assert.equal(live.provider.sent[0].setup.tools[0].functionDeclarations.length,6)
    providerMessage({setupComplete:{}})
    providerMessage({serverContent:{modelTurn:{parts:[audio]}}})
    live.client.emit('message',chunk,true)
    assert.ok(live.provider.sent.at(-1).realtimeInput.audio)
    providerMessage({serverContent:{interrupted:true}})
    assert.deepEqual(events.slice(-2).map(e=>e.type),['interrupt','greeting-complete'])
    providerMessage({serverContent:{turnComplete:true}})
    live.client.emit('message',chunk,true)
    const jpeg=Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(40),Buffer.from([255,217])]).toString('base64')
    input({type:'screen',jpeg})
    assert.deepEqual(live.provider.sent.at(-1),{realtimeInput:{video:{data:jpeg,mimeType:'image/jpeg'}}})
    providerMessage({toolCall:{functionCalls:[{id:'one',name:'open_view',args:{view:'project',project:'demo'}}]}})
    await new Promise(resolve=>setImmediate(resolve))
    const nav=events.at(-1)
    assert.equal(nav.type,'navigate')
    assert.equal(nav.slug,'demo')
    assert.equal(live.provider.sent.some(x=>x.toolResponse),false)
    input({type:'tool-result',token:nav.token,ok:true})
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(live.provider.sent.at(-1).toolResponse.functionResponses,[{id:'one',name:'open_view',response:{ok:true}}])
    providerMessage({serverContent:{turnComplete:true}})
    t.mock.timers.tick(200000)
    assert.equal(live.provider.readyState,1)
    input({type:'screen',jpeg:null})
    live.client.emit('close')
    await live.done
    assert.equal(live.client.code,1000)
    const tools=start(true,{system:{memory:false, web:async query=>({answer:'Verified',asOf:'2026-12-20',links:[{title:'Source',url:'https://example.com/'}],suggestions:'Google'}),quote:async()=>({price:125}),carMarket:async()=>({inventory:{bids24h:2}})}})
    const inject=m=>tools.provider.emit('message',Buffer.from(JSON.stringify(m)))
    const sent=[]
    tools.client.send=(data,{binary})=>{if(!binary)sent.push(JSON.parse(data))}
    tools.provider.emit('open')
    const functions=tools.provider.sent[0].setup.tools[0].functionDeclarations.map(x=>x.name)
    for(const n of ['crypto_quote','handlarborsen_market','search_web'])assert.ok(functions.includes(n))
    inject({setupComplete:{}});inject({serverContent:{turnComplete:true}});tools.client.emit('message',chunk,true)
    inject({toolCall:{functionCalls:[{id:'W',name:'search_web',args:{query:'OMXS30'}}]}})
    await new Promise(resolve=>setImmediate(resolve))
    assert.ok(sent.find(e=>e.type==='web-result'&&e.result.suggestions==='Google'))
    const response=tools.provider.sent.at(-1).toolResponse.functionResponses[0].response
    assert.deepEqual(response.sources,['Source'])
    assert.equal(response.suggestions,undefined)
    tools.client.emit('close');await tools.done
    const audioOnly=start(true)
    audioOnly.provider.emit('open')
    audioOnly.provider.emit('message',Buffer.from(JSON.stringify({setupComplete:{}})))
    audioOnly.client.emit('message',Buffer.from(JSON.stringify({type:'screen',jpeg})),false)
    await audioOnly.done
    assert.equal(audioOnly.client.code,1008)
    const stop=start(true)
    stop.abort.abort()
    await stop.done
    assert.equal(stop.client.code,1008)
    const disallowed=start(true,{read:()=>null})
    await disallowed.done
    assert.equal(disallowed.client.code,1008)
    assert.equal(disallowed.provider,stop.provider)
  }finally{t.mock.timers.reset();await vite.close()}
})
