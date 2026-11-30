/** Voice-only local capability; no browser storage, cloud fallback or shared Office key. */
type Fetcher=typeof fetch
type PairState={port:number;token:string;expires:number;idleMs:number;idleUntil:number}
const KEY=/^[A-Za-z0-9_-]{43}$/
const WEB_ORIGIN='https://omniraos.se'
const route='/api/atlas/voice-pilot/speech'
function validPort(port:number){return Number.isInteger(port)&&port>=1024&&port<=65535}
function options(signal:AbortSignal,body:BodyInit,type:string,token?:string):RequestInit&{targetAddressSpace:'loopback'}{
  return {method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',targetAddressSpace:'loopback',headers:{'Content-Type':type,...(token?{Authorization:'Bearer '+token}:{})},body,signal}
}
async function smallJson(r:Response,max=16384){
  if(!r.ok||!r.body)throw Error('local_unavailable')
  const reader=r.body.getReader(), chunks:Uint8Array[]=[];let size=0
  try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>max){await reader.cancel();throw Error('local_response_limit')}chunks.push(x.value)}}
  finally{reader.releaseLock()}
  const data=new Uint8Array(size);let offset=0;for(const c of chunks){data.set(c,offset);offset+=c.length}
  return JSON.parse(new TextDecoder().decode(data))
}
export async function loopbackVoicePermission():Promise<PermissionState|'unknown'>{
  try{return (await navigator.permissions.query({name:'loopback-network'} as unknown as PermissionDescriptor)).state}catch{return 'unknown'}
}
export class BrowserVoicePair {
  private state:PairState|null=null
  private pending:AbortController|null=null
  private expiry:ReturnType<typeof setTimeout>|null=null
  private active=new Set<AbortController>()
  constructor(private readonly fetcher:Fetcher=fetch,private readonly onChange:(ready:boolean)=>void=()=>{},private readonly getOrigin=()=>window.location.origin){}
  ready(){return this.state!==null&&Math.min(this.state.expires,this.state.idleUntil)>Date.now()}
  private scheduleExpiry(){
    if(this.expiry)clearTimeout(this.expiry)
    if(this.state)this.expiry=setTimeout(()=>void this.disconnect(),Math.max(0,Math.min(this.state.expires,this.state.idleUntil)-Date.now()))
  }
  async connect(port:number,code:string){
    if(this.pending||this.state||this.getOrigin()!==WEB_ORIGIN||!validPort(port)||!KEY.test(code))throw Error('invalid_pairing')
    const abort=new AbortController();this.pending=abort
    try{
      const response=await this.fetcher('http://127.0.0.1:'+port+'/pair',options(AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]),JSON.stringify({code}),'application/json'))
      const data=await smallJson(response,1024)
      if(this.pending!==abort||abort.signal.aborted)throw Error('pairing_cancelled')
      if(data.protocol!==1||!KEY.test(data.session??'')||data.voice!=='cillian'||data.paid!==false||!Number.isInteger(data.expiresInMs)||data.expiresInMs<1||data.expiresInMs>3600000)throw Error('invalid_pair_reply')
      if(!Number.isInteger(data.idleExpiresInMs)||data.idleExpiresInMs<1||data.idleExpiresInMs>600000)throw Error('invalid_idle_expiry')
      this.state={port,token:data.session,expires:Date.now()+data.expiresInMs,idleMs:data.idleExpiresInMs,idleUntil:Date.now()+data.idleExpiresInMs}
      this.scheduleExpiry()
      this.onChange(true)
    }finally{if(this.pending===abort)this.pending=null}
  }
  private clear(){
    this.pending?.abort();this.pending=null
    if(this.expiry)clearTimeout(this.expiry);this.expiry=null
    for(const a of this.active)a.abort();this.active.clear()
    const old=this.state;this.state=null;this.onChange(false);return old
  }
  async disconnect(){
    const old=this.clear();if(!old)return
    try{await this.fetcher('http://127.0.0.1:'+old.port+'/revoke',{...options(AbortSignal.timeout(2000),'{}','application/json',old.token),keepalive:true})}catch{/* local expiry is independently enforced */}
  }
  private async request(endpoint:'/tts'|'/stt',body:BodyInit,type:string,signal:AbortSignal){
    if(!this.ready()||this.getOrigin()!==WEB_ORIGIN)throw Error('local_pair_required')
    const state=this.state!,abort=new AbortController();this.active.add(abort)
    try{
      const r=await this.fetcher('http://127.0.0.1:'+state.port+endpoint,options(AbortSignal.any([abort.signal,signal,AbortSignal.timeout(55000)]),body,type,state.token))
      if(this.state!==state||abort.signal.aborted||signal.aborted){await r.body?.cancel();throw Error('local_session_ended')}
      if(r.status===403){await r.body?.cancel();this.clear();throw Error('local_session_expired')}
      if(r.ok){state.idleUntil=Date.now()+state.idleMs;this.scheduleExpiry()}
      return r
    }catch(error){if(!signal.aborted&&this.state===state)void this.disconnect();throw error}
    finally{this.active.delete(abort)}
  }
  async speech(text:string,signal:AbortSignal){
    const r=await this.request('/tts',JSON.stringify({mode:'local',voice:'cillian',text}),'application/json',signal)
    if(!r.ok)return r
    if(r.headers.get('content-type')!=='audio/pcm'||r.headers.get('x-atlas-voice-provider')!=='local-zonos'||r.headers.get('x-atlas-voice-paid')!=='false'){await r.body?.cancel();throw Error('invalid_local_speech')}
    return r
  }
  async transcribe(audio:Uint8Array,signal:AbortSignal){
    if(audio.length<3200||audio.length>960000||audio.length%2)throw Error('invalid_local_pcm')
    const r=await this.request('/stt',new Uint8Array(audio).buffer,'audio/pcm',signal)
    const result=await smallJson(r)
    if(result.provider!=='local-kb-whisper'||result.paid!==false||typeof result.text!=='string')throw Error('invalid_local_transcription')
    return result.text as string
  }
}
export function serverSpeech(text:string,voice:string,signal:AbortSignal){
  return fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voice}),signal})
}
