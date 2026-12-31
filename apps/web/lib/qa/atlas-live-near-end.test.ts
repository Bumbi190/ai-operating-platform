import { expect,test } from 'vitest'
import { PlaybackReference,NearEndGate } from '../atlas/voice-pilot/near-end'
const wave=(t:number)=>.13*Math.sin(t*2*Math.PI*181)+.07*Math.sin(t*2*Math.PI*347)+.04*Math.sin(t*2*Math.PI*727)
const voice=(t:number)=>.12*Math.sin(t*2*Math.PI*241)+.09*Math.sin(t*2*Math.PI*503)
function fixture(){
 const ref=new PlaybackReference()
 ref.add(Float32Array.from({length:48000},(_,i)=>wave(i/24000)),0)
 return {ref,gate:new NearEndGate()}
}
const frame=(end:number,f:(t:number)=>number)=>Float32Array.from({length:640},(_,i)=>f(end-.04+i/16000))
test('loud delayed playback leakage is suppressed across active generation',()=>{
 const {ref,gate}=fixture()
 for(let n=0;n<10;n++){
  const end=.5+n*.04
  const result=gate.process(frame(end,t=>wave(t-.08)*.85),end,ref,true)
  expect(result.frames.every(f=>f.every(v=>v===0))).toBe(true)
  expect(result.interrupt).toBe(false)
 }
})
test('real overlapping voice passes after sustained confirmation with preroll',()=>{
 const {ref,gate}=fixture()
 const input=[0,1,2].map(n=>frame(.5+n*.04,t=>wave(t-.08)*.25+voice(t)))
 const first=gate.process(input[0],.5,ref,true)
 const second=gate.process(input[1],.54,ref,true)
 const third=gate.process(input[2],.58,ref,true)
 expect(first.interrupt||second.interrupt).toBe(false)
 expect(third.interrupt).toBe(true)
 expect(third.frames).toEqual(input)
 expect(gate.process(frame(.62,voice),.62,ref,true).interrupt).toBe(false)
})
test('quiet and isolated unrelated transient cannot interrupt or leak after rejection',()=>{
 const {ref,gate}=fixture()
 const loud=gate.process(frame(.5,voice),.5,ref,true)
 expect(loud.frames).toHaveLength(0)
 const quiet=gate.process(frame(.54,()=>.003),.54,ref,true)
 expect(quiet.frames).toHaveLength(2)
 expect(quiet.frames.every(f=>f.every(v=>v===0))).toBe(true)
 expect(quiet.interrupt).toBe(false)
})
test('normal listening passes original quiet speech untouched',()=>{
 const {ref,gate}=fixture()
 const input=frame(.6,t=>.005*Math.sin(t*500))
 expect(gate.process(input,.6,ref,false).frames).toEqual([input])
})
test('cut discards future PCM but retains just-played echo reference',()=>{
 const {ref}=fixture()
 ref.cut(.5)
 expect(ref.at(.6)).toBe(0)
 expect(ref.at(.49)).toBeCloseTo(wave(.49),3)
 ref.prune(1.2)
 expect(ref.at(.49)).toBe(0)
})
test('echo at fractional delay and low background stay suppressed',()=>{
 const {ref,gate}=fixture()
 for(let n=0;n<8;n++){
  const end=.5+n*.04
  const result=gate.process(frame(end,t=>wave(t-.0375)*.8+.006*Math.sin(t*4027)),end,ref,true)
  expect(result.frames.every(f=>f.every(v=>v===0))).toBe(true)
  expect(result.interrupt).toBe(false)
 }
})
test('unconfirmed pending speech is never sent as speech after playback ends',()=>{
 const {ref,gate}=fixture()
 expect(gate.process(frame(.5,voice),.5,ref,true).frames).toHaveLength(0)
 const next=frame(.54,voice)
 const result=gate.process(next,.54,ref,false)
 expect(result.frames[0].every(v=>v===0)).toBe(true)
 expect(result.frames[1]).toEqual(next)
})

test('reference owns a copy when Web Audio or another consumer detaches playback PCM',()=>{
 const ref=new PlaybackReference(),gate=new NearEndGate()
 const playback=Float32Array.from({length:48000},(_,i)=>wave(i/24000))
 ref.add(playback,0)
 structuredClone(playback,{transfer:[playback.buffer]})
 expect(playback.byteLength).toBe(0)
 expect(ref.at(.49)).toBeCloseTo(wave(.49),3)
 for(let n=0;n<6;n++){
  const end=.5+n*.04
  const result=gate.process(frame(end,t=>wave(t-.08)),end,ref,true)
  expect(result.frames.every(f=>f.every(v=>v===0))).toBe(true)
  expect(result.interrupt).toBe(false)
 }
})

test('ringback suppression discards unqualified pending frames and then permits normal listening',()=>{
 const {ref,gate}=fixture()
 expect(gate.process(frame(.5,voice),.5,ref,true).frames).toHaveLength(0)
 const muted=gate.suppress(frame(.54,()=>.05))
 expect(muted.interrupt).toBe(false)
 expect(muted.frames).toHaveLength(2)
 expect(muted.frames.every(f=>f.every(v=>v===0))).toBe(true)
 const next=frame(.58,voice)
 expect(gate.process(next,.58,ref,false).frames).toEqual([next])
})

test('broadband playback at sub-millisecond delay is not mistaken for interruption',()=>{
 const sound=(t:number)=>.13*Math.sin(2*Math.PI*(170*t+36*t*t))+.09*Math.sin(2*Math.PI*(790*t+210*t*t))+.08*Math.sin(2*Math.PI*(1530*t+340*t*t))+.04*Math.sin(2*Math.PI*(2710*t+400*t*t))
 const ref=new PlaybackReference(),gate=new NearEndGate()
 ref.add(Float32Array.from({length:48000},(_,i)=>sound(i/24000)),0)
 for(let n=0;n<12;n++){
  const end=.6+n*.032
  const result=gate.process(Float32Array.from({length:512},(_,i)=>.85*sound(end-.032+i/16000-.03747)),end,ref,true)
  expect(result.frames.every(f=>f.every(v=>v===0))).toBe(true)
  expect(result.interrupt).toBe(false)
 }
})
