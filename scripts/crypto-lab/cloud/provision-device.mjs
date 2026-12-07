#!/usr/bin/env node
// One-time provisioning for a paper-summary upload token only.
// Never prints the token itself. This token cannot place crypto orders.
import {randomBytes,createHash} from 'node:crypto'
import {readFile,mkdir,writeFile,chmod} from 'node:fs/promises'
import path from 'node:path'
import {STATE_DIR} from '../config.mjs'

const tokenFile=path.join(STATE_DIR,'ingest-token-v1.txt')
async function main(){
  await mkdir(STATE_DIR,{recursive:true})
  let token
  try{
    token=(await readFile(tokenFile,'utf8')).trim()
  }catch(error){
    if(error.code!=='ENOENT')throw error
    token=randomBytes(32).toString('base64url')
    try{await writeFile(tokenFile,token+'\n',{flag:'wx',mode:0o600})}
    catch(error){
      if(error.code!=='EEXIST')throw error
      token=(await readFile(tokenFile,'utf8')).trim()
    }
  }
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new Error('INVALID_PAPER_UPLOAD_TOKEN_FILE')
  try{await chmod(tokenFile,0o600)}catch{}
  console.log(JSON.stringify({mode:'PAPER_ONLY',tokenSha256:createHash('sha256')
    .update(token,'utf8').digest('hex'),tokenLength:token.length,
    location:tokenFile,tokenExposed:false},null,2))
}
main().catch(error=>{
  console.error(JSON.stringify({result:'DEVICE_PROVISION_FAILED',error:String(error?.message||error)}))
  process.exitCode=1
})
