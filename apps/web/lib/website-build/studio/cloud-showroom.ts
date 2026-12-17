import {validScene,type LocalScene,type StudioScope} from './local-showroom'
import {maxModelBytes,checkGlb} from './model-preview'

export const partSize=3*1024*1024
export const maxPacked=maxModelBytes+16388
export const maxParts=Math.ceil(maxPacked/partSize)

// The private draft contains settings and GLB bytes only. No path, owner or publish flag.
export async function packScene(scene:LocalScene){
  if(!validScene(scene)) throw Error('Invalid settings')
  const {file,demo,turn,zoom,shot,night,looks}=scene
  const json=new TextEncoder().encode(JSON.stringify({version:1,demo,turn,zoom,shot,night,looks}))
  if(json.length>16384) throw Error('Settings too large')
  const bytes=new Uint8Array(4+json.length+(file?.size??0))
  new DataView(bytes.buffer).setUint32(0,json.length)
  bytes.set(json,4)
  if(file) bytes.set(new Uint8Array(await file.arrayBuffer()),4+json.length)
  parseScene(bytes.buffer)
  return bytes
}

export function parseScene(buffer:ArrayBuffer){
  if(buffer.byteLength<5||buffer.byteLength>maxPacked)throw Error('Size')
  const len=new DataView(buffer).getUint32(0)
  if(len>16384||len+4>buffer.byteLength)throw Error('Header')
  const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(buffer,4,len)))
  if(meta?.version!==1||Object.keys(meta).sort().join()!=='demo,looks,night,shot,turn,version,zoom') throw Error('Format')
  const {demo,turn,zoom,shot,night,looks}=meta
  const scene:LocalScene={file:null,demo,turn,zoom,shot,night,looks}
  if(!validScene(scene)) throw Error('Settings')
  const model=buffer.slice(len+4)
  if(model.byteLength)checkGlb(model)
  return {scene,model}
}

export async function cloudScene(scope:StudioScope,update?:LocalScene|null):Promise<LocalScene|undefined>{
  const request=async(action:string,body?:Uint8Array)=>{
    const params=new URLSearchParams({project:scope.project,action})
    const res=await fetch('/api/website-build/studio/showroom?'+params,{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'content-type':'application/octet-stream'},body:body?new Blob([new Uint8Array(body)]):undefined
    })
    if(!res.ok)throw Error('Storage unavailable')
    return res
  }
  if(update===null){await request('delete');return}
  if(update){
    const data=await packScene(update)
    const hash=await crypto.subtle.digest('SHA-256',data)
    for(let i=0;i*partSize<data.length;i++){
      await request('part'+i,data.subarray(i*partSize,(i+1)*partSize))
    }
    const finish=new Uint8Array(36)
    new DataView(finish.buffer).setUint32(0,data.length)
    finish.set(new Uint8Array(hash),4)
    await request('commit',finish)
    return
  }
  const res=await request('load')
  if(res.status===204)return
  const {url}=await res.json()
  if(new URL(url).protocol!=='https:')throw Error('Private URL required')
  const download=await fetch(url,{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'})
  if(!download.ok)throw Error('Download')
  const {scene,model}=parseScene(await download.arrayBuffer())
  if(model.byteLength)scene.file=new File([model],'Studio.glb',{type:'model/gltf-binary'})
  return scene
}
