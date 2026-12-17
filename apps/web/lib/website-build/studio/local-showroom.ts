import {maxModelBytes} from './model-preview'
import {finishes,shots} from './showroom'

export type StudioScope={operator:string;project:string}
export type LocalScene={file:File|null;demo:'car'|'bottle';turn:number;zoom:number;shot:number;night:boolean;looks:number[]}
export function localKey(scope:StudioScope) {
  if(!scope.operator?.trim() || !scope.project?.trim()) throw Error('Missing Studio owner')
  return [scope.operator,scope.project]
}
export function validScene(s:LocalScene) {
  return !!s && (s.file===null || (s.file instanceof File && s.file.size>0 && s.file.size<=maxModelBytes && /\.glb$/i.test(s.file.name))) &&
    ['car','bottle'].includes(s.demo) && typeof s.night==='boolean' &&
    Number.isInteger(s.turn) && s.turn>=0 && s.turn<=360 &&
    Number.isInteger(s.zoom) && s.zoom>=60 && s.zoom<=175 &&
    Number.isInteger(s.shot) && !!shots[s.shot] &&
    Array.isArray(s.looks) && s.looks.every(n=>Number.isInteger(n) && !!finishes[n])
}

// Explicit, device-local working copy. Never a source of approval or publication authority.
export async function localScene(scope:StudioScope,update?:LocalScene|null) {
  const key=localKey(scope)
  if(update && !validScene(update)) throw Error('Invalid scene')
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('omnira-local-showrooms',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('scenes')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
  try {
    return await new Promise<LocalScene|undefined>((resolve,reject)=>{
      const tx=db.transaction('scenes',update===undefined?'readonly':'readwrite')
      const store=tx.objectStore('scenes')
      const read=update===undefined?store.get(key):undefined
      if(update===null) store.delete(key)
      else if(update) store.put(update,key)
      tx.onabort=()=>reject(tx.error)
      tx.oncomplete=()=>{
        const result=read?.result
        if(result!==undefined && !validScene(result)) reject(Error('Invalid saved scene'))
        else resolve(result)
      }
    })
  } finally {db.close()}
}
