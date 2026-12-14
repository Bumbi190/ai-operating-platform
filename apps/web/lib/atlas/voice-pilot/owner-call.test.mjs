import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as p from './owner-call.ts'
test('the greeting is one short server-owned request and the microphone flush is fixed',()=>{
  const greeting=p.atlasGreetingRequest()
  assert.equal(greeting.clientContent.turnComplete,true)
  assert.equal(greeting.clientContent.turns[0].role,'user')
  assert.match(greeting.clientContent.turns[0].parts[0].text,/Hej.*Atlas/)
  const flush=new TextEncoder().encode('{"type":"audio-stream-end"}')
  assert.equal(p.ownerCallControl(flush),'audio-stream-end')
  for(const s of ['{"type":"audio-stream-end","text":"anything"}','{"type":"text"}','{}','']) {
    assert.equal(p.ownerCallControl(new TextEncoder().encode(s)),null)
  }
})
test('finish only a fresh talking interval; bound repeat signals per session',()=>{
  assert.equal(p.mayFlushVoiceTurn(0,0),false)
  assert.equal(p.mayFlushVoiceTurn(1000,0),false)
  assert.equal(p.mayFlushVoiceTurn(5000,0),true)
  assert.equal(p.mayFlushVoiceTurn(5000,4),false)
})
test('one or two ring pulses stay local and stop before voice playback',()=>{
  assert.deepEqual(p.OWNER_RING_PULSES,[0,1.05])
})
test('gateway and browser opt into protocol and order output before completion',async()=>{
  const s=await readFile(new URL('./owner-gemini-stream.ts',import.meta.url),'utf8')
  const c=await readFile(new URL('../../../components/platform/vnext/AtlasGeminiOwnerEntry.tsx',import.meta.url),'utf8')
  const r=await readFile(new URL('../../../app/api/atlas/gemini-owner/stream/route.ts',import.meta.url),'utf8')
  assert.match(r,/searchParams\.get\('call'\)==='1'/)
  assert.match(s,/atlasGreetingRequest\(\)/)
  assert.match(s,/realtimeInput:\{audioStreamEnd:true\}/)
  assert.match(s,/browser\.send\(bytes,\{binary:true\}\)[\s\S]*?event\('turn-complete'\)/)
  assert.match(c,/!micSend/)
  assert.match(c,/Jag har pratat klart/)
})
