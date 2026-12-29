export const OWNER_RING_PULSES = Object.freeze([0,1.05])
export const OWNER_END_AUDIO = '{"type":"audio-stream-end"}'

export function atlasGreetingRequest() {
  return {clientContent:{turns:[{role:'user',parts:[{text:'Hälsa nu kort på svenska. Säg: Hej André, det är Atlas. Vad vill du göra idag?'}]}],turnComplete:true}}
}

export function ownerCallControl(frame:Uint8Array) {
  if(frame.byteLength!==OWNER_END_AUDIO.length)return null
  return new TextDecoder().decode(frame)===OWNER_END_AUDIO?'audio-stream-end':null
}

export function mayFlushVoiceTurn(bytes:number,flushes:number,singleTrial=false) {
  return bytes>=3200&&(singleTrial||flushes<4)
}

export function startOwnerRingback(ctx:AudioContext) {
  const tones:OscillatorNode[]=[]
  const envelopeNodes:GainNode[]=[]
  const base=ctx.currentTime+.015
  for(const delay of OWNER_RING_PULSES){
    const t=base+delay, gain=ctx.createGain(), tone=ctx.createOscillator()
    tone.frequency.value=425
    gain.gain.setValueAtTime(0,t)
    gain.gain.linearRampToValueAtTime(.035,t+.018)
    gain.gain.setValueAtTime(.035,t+.24)
    gain.gain.linearRampToValueAtTime(0,t+.29)
    tone.connect(gain);gain.connect(ctx.destination)
    tones.push(tone);envelopeNodes.push(gain)
    tone.start(t);tone.stop(t+.30)
  }
  return ()=>{
    for(const tone of tones){try{tone.stop()}catch{}tone.disconnect()}
    for(const gain of envelopeNodes)gain.disconnect()
  }
}
