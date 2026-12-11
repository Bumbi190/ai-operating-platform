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
