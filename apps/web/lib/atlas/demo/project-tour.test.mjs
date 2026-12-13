import test from 'node:test'
import assert from 'node:assert/strict'
import { OMNIRA_DEMO_PROJECTS, OMNIRA_DEMO_SCRIPT, OMNIRA_DEMO_CONTEXT } from './project-tour.mjs'

test('the teacher tour contains four confirmed public product descriptions and only scoped project links',()=>{
  assert.deepEqual(OMNIRA_DEMO_PROJECTS.map(p=>p.slug),['handlarborsen','familje-stunden','gainpilot','ai-media-automation'])
  for(const p of OMNIRA_DEMO_PROJECTS){
    assert.equal(p.href,'/projects/'+p.slug+'?ui=vnext')
    assert.ok(OMNIRA_DEMO_SCRIPT.includes(p.name))
    assert.ok(OMNIRA_DEMO_CONTEXT.includes(p.description))
  }
  assert.doesNotMatch(OMNIRA_DEMO_SCRIPT,/https?:|@|[0-9]{2,}|selftest|hemlig kod/i)
  assert.ok(OMNIRA_DEMO_SCRIPT.length<1200)
  assert.match(OMNIRA_DEMO_CONTEXT,/Gissa inte/)
})

test('a broad Swedish question explicitly asks for all four projects and an accurate short answer',()=>{
    assert.match(OMNIRA_DEMO_CONTEXT,/ge mig en sammanfattning vad Omnira är och vad Omnira gör/i)
    assert.match(OMNIRA_DEMO_CONTEXT,/även om.*inte.*projekt/i)
    assert.match(OMNIRA_DEMO_CONTEXT,/nämn alltid alla fyra/i)
    assert.match(OMNIRA_DEMO_SCRIPT,/The Prompt\. Ett engelskspråkigt/)
    assert.doesNotMatch(OMNIRA_DEMO_SCRIPT,/operativsystem/)
    assert.ok(OMNIRA_DEMO_SCRIPT.trim().split(/\s+/).length<=76)
})

test('the spoken overview also covers building, Trading, Crypto Lab and Office',()=>{
  for(const name of ['Bygg med Atlas','Trading','Crypto Lab','Office']) assert.ok(OMNIRA_DEMO_SCRIPT.includes(name))
})
