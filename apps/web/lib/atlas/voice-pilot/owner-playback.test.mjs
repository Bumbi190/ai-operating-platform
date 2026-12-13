import test from 'node:test'
import assert from 'node:assert/strict'
import * as pcm from './pcm.ts'

test('normal socket closure preserves a queued answer; denied or revoked streams stop immediately',()=>{
  const plan=pcm.ownerVoiceClosePlan
  assert.equal(typeof plan,'function')
  assert.deepEqual(plan(1000,true,true,26,10,3),{status:'ended',drainMs:16000})
  assert.deepEqual(plan(1000,true,true,10.3,10,1),{status:'ended',drainMs:300})
  assert.deepEqual(plan(1000,true,true,26,10,0),{status:'ended',drainMs:0})
  assert.deepEqual(plan(1008,true,true,26,10,3),{status:'denied',drainMs:0})
  assert.deepEqual(plan(1011,true,true,26,10,3),{status:'denied',drainMs:0})
  assert.deepEqual(plan(1000,true,false,0,10,0),{status:'no-answer',drainMs:0})
  assert.deepEqual(plan(1000,false,false,0,10,0),{status:'denied',drainMs:0})
  assert.deepEqual(plan(1000,true,true,90,10,5),{status:'ended',drainMs:25000})
})
