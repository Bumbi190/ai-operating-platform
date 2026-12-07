/** Non-exportable browser identity. The helper remembers only its approved public key
 * for its current lifetime; no bearer capability survives a disconnect or reload. */
const DB='omnira-atlas-local-voice-v2', STORE='identity', KEY='browser-key'
function open():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1)
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE)}
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(Error('identity_store_unavailable'))
    req.onblocked=()=>reject(Error('identity_store_blocked'))
  })
}
async function read(db:IDBDatabase):Promise<CryptoKeyPair|undefined>{
  return new Promise((resolve,reject)=>{
    const req=db.transaction(STORE).objectStore(STORE).get(KEY)
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(Error('identity_read_failed'))
  })
}
async function insert(db:IDBDatabase,pair:CryptoKeyPair):Promise<void>{
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite')
    tx.objectStore(STORE).add(pair,KEY)
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(Error('identity_write_failed'))
    tx.onerror=()=>reject(Error('identity_write_failed'))
  })
}
let epoch=0
export async function localVoiceIdentity():Promise<CryptoKeyPair>{
  const captured=epoch,db=await open()
  try{
    let pair=await read(db)
    if(!pair){
      const generated=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify'])
      if(captured!==epoch)throw Error('identity_revoked')
      try{await insert(db,generated)}catch{ /* another tab may have inserted */ }
      pair=await read(db)
    }
    if(captured!==epoch||!pair||pair.privateKey?.type!=='private'||pair.privateKey.extractable!==false||pair.privateKey.algorithm.name!=='ECDSA'||pair.publicKey?.type!=='public'||pair.publicKey.algorithm.name!=='ECDSA')throw Error('identity_invalid')
    return pair
  }finally{db.close()}
}
export async function forgetLocalVoiceIdentity(){
  epoch++
  const db=await open()
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(KEY)
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(Error('identity_revoke_failed'));tx.onerror=()=>reject(Error('identity_revoke_failed'))
    })
  }finally{db.close()}
}
