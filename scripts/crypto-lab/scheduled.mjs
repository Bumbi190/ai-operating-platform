#!/usr/bin/env node
// Hourly read-only-feed paper tick; all order execution is local simulation.
import { spawnSync } from 'node:child_process'
import { appendFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { STATE_DIR } from './config.mjs'

const cli=join(dirname(fileURLToPath(import.meta.url)),'cli.mjs')
const call=spawnSync(process.execPath,[cli,'tick'],{encoding:'utf8',timeout:90_000,
  windowsHide:true,maxBuffer:200_000})
const at=new Date().toISOString()
const entry={at,exitCode:call.status??1,signal:call.signal||null,
  result:call.status===0?'PAPER_TICK_OK':'FAILED_CLOSED',
  message:(call.status===0?call.stdout:call.stderr || call.error?.message || '').slice(0,450)}
try{
  await mkdir(STATE_DIR,{recursive:true})
  await appendFile(join(STATE_DIR,'runner-log.jsonl'),JSON.stringify(entry)+'\n',{encoding:'utf8'})
}catch(err){console.error('PAPER_LOG_FAILED',String(err.message));process.exitCode=1}
if(call.status!==0){
  console.error(entry)
  process.exitCode=1
}else console.log('PAPER_TICK_OK',at)
