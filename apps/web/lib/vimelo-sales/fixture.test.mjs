import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeFixturePreview, renderFixtureReview } from './fixture.mjs'

test('sample batch has five fictional review items with varied real demo routes and blocked cases',()=>{
 const result=makeFixturePreview()
 assert.equal(result.reviewQueue.length,5)
 assert.equal(result.realSends,0)
 assert.equal(result.sendEnabled,false)
 assert.deepEqual(new Set(result.reviewQueue.map(d=>d.demo.id)),new Set(['restaurant','paving','facade']))
 assert.deepEqual(new Set(result.blocked.map(x=>x.reason)),new Set(['identity_already_reserved','suppressed_or_excluded','company_role_review_required','no_approved_demo','weekly_cap']))
 assert.ok(result.reviewQueue.every(d=>d.recipientPreview.endsWith('.example')))
 assert.equal(result.week.remaining,0)
})

test('portable review contains draft and demo details, no tracking, submit or sending control',()=>{
 const html=renderFixtureReview(makeFixturePreview())
 assert.match(html,/TESTLÄGE/)
 assert.match(html,/Ingen riktig e-post/)
 assert.match(html,/Väntar på granskning/)
 assert.match(html,/Interaktiv fasadtvätt före och efter/)
 assert.doesNotMatch(html,/<script|<form|mailto:|<img|Skicka mejl/i)
 assert.doesNotMatch(html,/Fiktiva Spärrade AB|Fiktiva Delade AB/)
})

test('paused project and unresolved platform stop are displayed as stopped only',()=>{
 const result=makeFixturePreview({id:'local-proj',slug:'vimelo',executionPaused:true},false)
 assert.equal(result.status,'stopped')
 assert.equal(result.reviewQueue.length,0)
 assert.match(renderFixtureReview(result),/Stoppad/)
 assert.equal(makeFixturePreview({id:'local-proj',slug:'vimelo',executionPaused:false},null).status,'stopped')
})
