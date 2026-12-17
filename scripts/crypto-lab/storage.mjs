// Atomic local paper ledger. Single-writer lock; never stored inside the Git repo.
import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { STATE_DIR, STATE_PATH, POLICY } from './config.mjs'
import { createState, verifyState } from './engine.mjs'

export async function loadState(path = STATE_PATH) {
  let payload
  try { payload=await fs.readFile(path,'utf8') }
  catch (error) { if (error.code==='ENOENT') return null; throw error }
  return verifyState(JSON.parse(payload))
}
export async function saveState(state, path = STATE_PATH) {
  verifyState(state)
  const temporary=path+'.'+randomUUID()+'.tmp'
  try{
    await fs.writeFile(temporary,JSON.stringify(state,null,2)+'\n',{encoding:'utf8',flag:'wx'})
    await fs.rename(temporary,path)
  } finally {
    await fs.rm(temporary,{force:true}).catch(()=>{})
  }
}
export async function lockedUpdate(transform, {dir=STATE_DIR,path=STATE_PATH,nowMs=Date.now()}={}) {
  await fs.mkdir(dir,{recursive:true})
  const lockPath=path+'.lock'
  let handle
  try{handle=await fs.open(lockPath,'wx')}
  catch(error){if(error.code==='EEXIST')throw new Error('PAPER_LEDGER_LOCKED');throw error}
  try{
    const prior=(await loadState(path)) || createState(nowMs,POLICY)
    const result=await transform(prior)
    if(!result || result.mode!=='PAPER_ONLY')throw new Error('PAPER_ONLY_REQUIRED')
    await saveState(result,path)
    return result
  } finally {
    await handle.close()
    await fs.rm(lockPath,{force:true})
  }
}
