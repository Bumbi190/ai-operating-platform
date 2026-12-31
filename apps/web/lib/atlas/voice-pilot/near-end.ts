// In-memory reference to decoded playback buffers, never persisted or logged.
// Times use the same AudioContext clock as mic capture and scheduled audio.
type Segment={samples:Float32Array;start:number;end:number}
export class PlaybackReference {
 private segments:Segment[]=[]
 add(samples:Float32Array,start:number){
  // AudioBufferSourceNode.start may detach channel buffers in Web Audio.
  this.segments.push({samples:samples.slice(),start,end:start+samples.length/24000})
  if(this.segments.length>600)this.segments.shift()
 }
 prune(now:number){this.segments=this.segments.filter(s=>s.end>now-.55)}
 cut(now:number){
  this.segments=this.segments.filter(s=>s.start<now).map(s=>({...s,end:Math.min(s.end,now)}))
  this.prune(now)
 }
 at(t:number){
  for(const s of this.segments){
   if(t<s.start)break
   if(t>=s.end)continue
   const x=(t-s.start)*24000,i=Math.floor(x)
   return (s.samples[i]??0)*(1-(x-i))+(s.samples[i+1]??0)*(x-i)
  }
  return 0
 }
 similarity(samples:Float32Array,end:number){
  this.prune(end)
  if(!this.segments.length)return 0
  // Restrict search to the past and a plausible acoustic/capture delay.
  const relevant=this.segments.filter(s=>s.start<end&&s.end>end-samples.length/16000-.35)
  if(!relevant.length)return 0
  let best=0
  for(let delay=0;delay<=.34;delay+=.001){
   let xx=0,yy=0,xy=0,segment=0
   for(let i=0;i<samples.length;i+=8){
    const t=end-(samples.length-i)/16000-delay
    while(segment<relevant.length&&relevant[segment].end<=t)segment++
    const s=relevant[segment]
    let y=0
    if(s&&t>=s.start&&t<s.end){
     const x=(t-s.start)*24000,j=Math.floor(x)
     y=(s.samples[j]??0)*(1-(x-j))+(s.samples[j+1]??0)*(x-j)
    }
    const a=samples[i]
    xx+=a*a;yy+=y*y;xy+=a*y
   }
   if(xx>1e-8&&yy>1e-8)best=Math.max(best,Math.abs(xy)/Math.sqrt(xx*yy))
  }
  return best
 }
}
export class NearEndGate {
 private noise=.003
 private pending:Float32Array[]=[]
 private pendingMs=0
 private accepted=false
 suppress(samples:Float32Array):{frames:Float32Array[];interrupt:boolean}{
  const frames=[...this.pending.map(x=>new Float32Array(x.length)),new Float32Array(samples.length)]
  this.pending=[];this.pendingMs=0;this.accepted=false
  return {frames,interrupt:false}
 }
 process(samples:Float32Array,end:number,reference:PlaybackReference,active:boolean):{frames:Float32Array[];interrupt:boolean}{
  if(!samples.length)return {frames:[],interrupt:false}
  let energy=0
  for(const sample of samples)energy+=sample*sample
  const rms=Math.sqrt(energy/samples.length)
  if(!active){
   this.accepted=false
   const frames=[...this.pending.map(x=>new Float32Array(x.length)),samples]
   this.pending=[];this.pendingMs=0
   if(rms<.02)this.noise=.95*this.noise+.05*rms
   return {frames,interrupt:false}
  }
  // Strong playback correlation or quiet residuals cannot be user evidence.
  const possibleVoice=rms>Math.max(.018,this.noise*3.5)&&reference.similarity(samples,end)<.82
  if(!possibleVoice){
   const frames=[...this.pending.map(x=>new Float32Array(x.length)),new Float32Array(samples.length)]
   this.pending=[];this.pendingMs=0
   this.accepted=false
   return {frames,interrupt:false}
  }
  if(this.accepted)return {frames:[samples],interrupt:false}
  this.pending.push(samples);this.pendingMs+=samples.length/16
  if(this.pendingMs<100)return {frames:[],interrupt:false}
  const frames=this.pending
  this.pending=[];this.pendingMs=0;this.accepted=true
  return {frames,interrupt:true}
 }
}
